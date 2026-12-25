// Starts the real, built PromptPro under tauri-driver and drives it over plain WebDriver.
// Every workflow test runs against the real Rust backend and a real SQLite file in $HOME.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { deflateSync } from 'node:zlib'

const BIN = resolve(process.env.PROMPTPRO_BIN ?? 'src-tauri/target/debug/prompt-pro')
const DATA = [join(homedir(), '.local/share/com.promptpro.dev'), join(homedir(), '.config/com.promptpro.dev')]
const DRIVER = 'http://127.0.0.1:4444'
const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf'

let driver
let marks = 0

function portOpen(port) {
  return new Promise(ok => {
    const s = connect(port, '127.0.0.1', () => { s.end(); ok(true) })
    s.on('error', () => ok(false))
  })
}

// Every retry is printed as a test diagnostic, so a run that needed one says so rather than hiding it.
const retried = why => console.log(`retried: ${why}`)

async function call(method, path, body, ms = 60000) {
  const res = await fetch(DRIVER + path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(ms),
  })
  const json = await res.json()
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${json.value?.error ?? ''} ${json.value?.message ?? ''}`)
  return json.value
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

/** Starts tauri-driver once per test file. */
export async function startDriver() {
  if (!existsSync(BIN)) throw new Error(`PromptPro binary not found at ${BIN}; build it first`)
  driver = spawn('tauri-driver', ['--port', '4444'], { stdio: 'ignore' })
  for (let i = 0; i < 100; i++) {
    if (await portOpen(4444)) return
    await sleep(100)
  }
  throw new Error('tauri-driver did not start on port 4444')
}

export function stopDriver() {
  driver?.kill()
}

/** Deletes everything PromptPro stored, so a test starts like a first run. */
export function resetData() {
  for (const dir of DATA) rmSync(dir, { recursive: true, force: true })
}

/** One running PromptPro window. */
class App {
  constructor(id) { this.s = `/session/${id}` }

  /** Runs a script in the page and returns its result. */
  run(script, ...args) { return call('POST', `${this.s}/execute/sync`, { script, args }) }

  /** Calls a backend command through Tauri's IPC, as the UI does; resolves to {ok} or {err}. */
  ipc(cmd, args = {}) {
    return call('POST', `${this.s}/execute/async`, { args: [cmd, args], script: `
      const [cmd, args, done] = arguments, id = Math.floor(Math.random() * 1e9)
      window['_' + (id + 1)] = ok => done({ ok }); window['_' + (id + 2)] = err => done({ err })
      window.__TAURI_IPC__({ cmd, callback: id + 1, error: id + 2, ...args })` })
  }

  /** A PNG screenshot of the current window's page, as a Buffer. */
  async screenshot() { return Buffer.from(await call('GET', `${this.s}/screenshot`), 'base64') }

  /** Resizes the current window, as dragging its edge does. */
  resize(width, height) { return call('POST', `${this.s}/window/rect`, { width, height }) }

  /** Handles of the app's open webview windows (the main window, and the Deck once opened). */
  windows() { return call('GET', `${this.s}/window/handles`) }

  /** Closes the current window, as its close button does. */
  closeWindow() { return this.step('close the window', () => call('DELETE', `${this.s}/window`)) }

  /** Sends further commands to the window with `handle`. */
  switchTo(handle) { return call('POST', `${this.s}/window`, { handle }) }

  /** Waits for a window that is not in `known`, switches to it and returns its handle. */
  async switchToNew(known) {
    return this.step('switch to the new window', async () => {
      for (let i = 0; i < 75; i++) {
        const h = (await this.windows()).find(h => !known.includes(h))
        if (h) { await this.switchTo(h); return h }
        await sleep(200)
      }
      throw new Error('no new window opened')
    })
  }

  /** Dispatches a keydown for `key` (with {altKey, shiftKey, ctrlKey}) on the element at `css`. */
  async press(css, key, mods = {}) {
    await this.step(`press ${key} ${JSON.stringify(mods)}`, async () => {
      const el = await this.find(css)
      await this.run(`arguments[0].dispatchEvent(new KeyboardEvent('keydown', { key: arguments[1], bubbles: true, cancelable: true, ...arguments[2] }))`, { [ELEMENT]: el }, key, mods)
    })
  }

  /** Polls a page script until it returns something truthy; fails naming `what`. */
  async waitFor(what, script, ...args) {
    const end = Date.now() + 15000
    while (Date.now() < end) {
      const v = await this.run(script, ...args).catch(() => null)
      if (v) return v
      await sleep(200)
    }
    throw new Error(`timed out waiting for ${what}`)
  }

  /** The first element matching a CSS selector. */
  async find(css) {
    await this.waitFor(css, 'return !!document.querySelector(arguments[0])', css)
    const ref = await call('POST', `${this.s}/element`, { using: 'css selector', value: css })
    const id = ref[ELEMENT]
    if (!id) throw new Error(`no element reference in ${JSON.stringify(ref)}`)
    return id
  }

  /** The first visible button whose text is exactly `text`. */
  async button(text) {
    const mark = `b${++marks}`
    await this.waitFor(`button "${text}"`, `
      const b = [...document.querySelectorAll('button')].find(b => { const t = b.innerText.replace(/\\s+/g, ' ').trim(); return (t === arguments[0] || t.startsWith(arguments[0] + ' ')) && b.getClientRects().length })
      if (b) { b.setAttribute('data-e2e', arguments[1]); b.scrollIntoView({ block: 'center' }) }
      return !!b`, text, mark)
    return this.find(`[data-e2e="${mark}"]`)
  }

  // WebKitGTK's driver cannot synthesise pointer or key input into a window under Xvfb
  // ("unsupported operation"). Then the step falls back to DOM events on the same element:
  // the webview, React handlers, Rust backend and SQLite stay real; only OS-level input is skipped.
  async click(el) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await call('POST', `${this.s}/element/${el}/click`, {})
      } catch (e) {
        if (/unsupported operation/.test(e.message)) return this.run('arguments[0].click()', { [ELEMENT]: el })
        // A toast can sit over the target for a few seconds; a person waits for it, so does the test.
        if (attempt === 2 || !/click intercepted/.test(e.message) || !/data-sonner-toast/.test(e.message)) throw e
        retried('a toast covered the click target')
        await this.waitFor('the toasts to close', 'return !document.querySelector("[data-sonner-toast]")')
      }
    }
  }

  /** Marks the element `pick` finds (its last argument is the mark) and clicks it. A list that re-renders
   * between marking and clicking replaces the marked element, so mark again, up to three times. */
  async markAndClick(what, pick, ...args) {
    for (let attempt = 1; ; attempt++) {
      const mark = `m${++marks}`
      await this.waitFor(what, pick, ...args, mark)
      try {
        const ref = await call('POST', `${this.s}/element`, { using: 'css selector', value: `[data-e2e="${mark}"]` })
        return await this.click(ref[ELEMENT])
      } catch (e) {
        if (attempt === 3 || !/no such element|stale/.test(e.message)) throw e
        retried(`${what} re-rendered before the click`)
      }
    }
  }

  async type(el, text) {
    const ref = { [ELEMENT]: el }
    const before = await this.run('return arguments[0].value', ref)
    await call('POST', `${this.s}/element/${el}/value`, { text }).catch(e => {
      if (!/unsupported operation/.test(e.message)) throw e
    })
    if ((await this.run('return arguments[0].value', ref)) !== before) return
    // The driver accepted the keys but none arrived: set the value the way React's onChange sees it.
    await this.run(`
      const el = arguments[0], proto = Object.getPrototypeOf(el)
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, el.value + arguments[1])
      el.dispatchEvent(new Event('input', { bubbles: true }))`, ref, text)
    if ((await this.run('return arguments[0].value', ref)) === before) throw new Error('typing changed nothing')
  }

  async clickButton(text) {
    await this.step(`click "${text}"`, () => this.markAndClick(`button "${text}"`, `
      const b = [...document.querySelectorAll('button')].find(b => { const t = b.innerText.replace(/\\s+/g, ' ').trim(); return (t === arguments[0] || t.startsWith(arguments[0] + ' ')) && b.getClientRects().length })
      if (b) { b.setAttribute('data-e2e', arguments[1]); b.scrollIntoView({ block: 'center' }) }
      return !!b`, text))
  }
  async clickCss(css) {
    await this.step(`click ${css}`, async () => {
      const el = await this.find(css)
      await this.run("arguments[0].scrollIntoView({ block: 'center' })", { [ELEMENT]: el })
      await this.click(el)
    })
  }
  async fill(css, text) { await this.step(`fill ${css}`, async () => this.type(await this.find(css), text)) }

  /** Runs one step; on failure saves a screenshot to $E2E_ARTIFACTS and names the step. */
  async step(name, fn) {
    try {
      return await fn()
    } catch (e) {
      const dir = process.env.E2E_ARTIFACTS
      if (dir) {
        const png = await call('GET', `${this.s}/screenshot`).catch(() => null)
        if (png) writeFileSync(join(dir, `${name.replace(/\W+/g, '_')}.png`), Buffer.from(png, 'base64'))
      }
      const where = await this.run(`
        const el = document.querySelector('[data-e2e="b' + arguments[0] + '"]')
        const r = el && el.getBoundingClientRect()
        const top = r && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
        return { window: [innerWidth, innerHeight], rect: r && [r.x, r.y, r.width, r.height].map(Math.round),
                 covered: top && top !== el && !el.contains(top) ? top.outerHTML.slice(0, 160) : null,
                 errors: window.__e2eErrors,
                 page: document.body.innerText.replace(/\\s+/g, ' ').slice(0, 700) }`, marks).catch(() => null)
      throw new Error(`step "${name}" failed: ${e.message} ${JSON.stringify(where)}`)
    }
  }

  /** Clicks the button titled, named or labelled `title` inside the smallest card that shows `text`. */
  async clickInCard(text, title) {
    await this.step(`click "${title}" on "${text}"`, () => this.markAndClick(`"${title}" on "${text}"`, `
        const [text, title, mark] = arguments
        const named = b => b.title === title || b.getAttribute('aria-label') === title || b.innerText.replace(/\\s+/g, ' ').trim() === title
        const inCard = d => [...d.querySelectorAll('button')].find(named)
        const card = [...document.querySelectorAll('div')].filter(d => d.innerText.includes(text) && inCard(d))
          .sort((a, b) => a.innerText.length - b.innerText.length)[0]
        const b = card && inCard(card)
        if (b) { b.setAttribute('data-e2e', mark); b.scrollIntoView({ block: 'center' }) }
        return !!b`, text, title))
  }

  /** Clicks the smallest element whose text includes `text` (a list entry, a tab). */
  async clickText(text) {
    await this.step(`click text "${text}"`, () => this.markAndClick(`text "${text}"`, `
          const el = [...document.querySelectorAll('body *')].filter(e => e.getClientRects().length && e.innerText && e.innerText.toLowerCase().includes(arguments[0].toLowerCase()))
            .sort((a, b) => a.innerText.length - b.innerText.length)[0]
          if (el) { el.setAttribute('data-e2e', arguments[1]); el.scrollIntoView({ block: 'center' }) }
          return !!el`, text))
  }

  /** Replaces a field's text. */
  async replace(css, text) {
    await this.step(`replace ${css}`, async () => {
      const el = await this.find(css)
      await this.run(`
        const el = arguments[0], proto = Object.getPrototypeOf(el)
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, '')
        el.dispatchEvent(new Event('input', { bubbles: true }))`, { [ELEMENT]: el })
      await this.type(el, text)
    })
  }

  /** Chooses the option whose text is `label` in a <select>, as picking it in the list does. */
  async choose(css, label) {
    await this.step(`choose "${label}" in ${css}`, async () => {
      await this.find(css)
      await this.waitFor(`option "${label}"`, `
        const s = document.querySelector(arguments[0])
        const o = [...s.options].find(o => o.textContent.trim() === arguments[1])
        if (!o) return false
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, o.value)
        s.dispatchEvent(new Event('change', { bubbles: true }))
        return true`, css, label)
    })
  }

  /** The text of an open native dialog, or null. */
  alertText() { return call('GET', `${this.s}/alert/text`).catch(() => null) }
  acceptAlert() { return call('POST', `${this.s}/alert/accept`, {}) }

  /** Waits until the page no longer shows `text`. */
  noText(text) {
    return this.step(`no "${text}"`, () => this.waitFor(`"${text}" to disappear`, 'return !document.body.innerText.includes(arguments[0])', text))
  }

  /** Waits until the page shows `text` as rendered text (not inside a form field). */
  seeText(text) {
    return this.step(`see "${text}"`, () => this.waitFor(`text "${text}"`, 'return document.body.innerText.includes(arguments[0])', text))
  }

  /** Opens a page from the main navigation (`label` as shown there, or under "More"). */
  async go(label) {
    await this.step(`go to ${label}`, async () => {
      const mark = `n${++marks}`
      const pick = `
        const nav = [...document.querySelectorAll('nav[aria-label="Main"]')].find(n => n.getClientRects().length)
        const a = nav && [...nav.querySelectorAll('a, [role="menuitem"]')].find(a => a.innerText.trim() === arguments[0] && a.getClientRects().length)
        if (a) a.setAttribute('data-e2e', arguments[1])
        return !!a`
      if (!(await this.run(pick, label, mark))) await this.click(await this.button('More'))
      await this.markAndClick(`"${label}" in the navigation`, pick, label)
    })
  }

  /** Fails if the page shows `text` after `ms` milliseconds (for things that must not appear). */
  async neverText(text, ms = 3000) {
    await this.step(`never "${text}"`, async () => {
      await sleep(ms)
      if (await this.run('return document.body.innerText.includes(arguments[0])', text)) throw new Error(`"${text}" appeared`)
    })
  }

  /** Waits until the form field matching `css` holds exactly `value`. */
  seeValue(css, value) {
    return this.step(`${css} holds "${value}"`, () => this.waitFor(`${css} to hold "${value}"`,
      'const el = document.querySelector(arguments[0]); return !!el && el.value === arguments[1]', css, value))
  }

  /** Closes the app and waits until its process is gone, so the next launch() is a real restart. */
  async quit() {
    await call('DELETE', this.s).catch(() => {}) // WebKitWebDriver may answer an error once the window is gone
    for (let i = 0; i < 50; i++) {
      if (spawnSync('pgrep', ['-f', BIN]).status !== 0) return
      if (i === 25) spawnSync('pkill', ['-f', BIN])
      await sleep(200)
    }
    throw new Error('PromptPro did not exit')
  }
}

/** Launches the app and waits until the main window has rendered. */
/**
 * Starts the app. A new install first asks about clipboard capture; by default this ticks
 * "Also keep pictures you copy" and answers "Turn on capture" as a person would, and `{ firstRun: 'leave' }` leaves the card open.
 */
export async function launch({ firstRun = 'accept' } = {}) {
  // Starting a session starts the app. Now and then the driver never answers (the run then lost a whole
  // test at the 60 s limit), so give it 30 s, stop whatever was started, and try again, up to three times.
  let sessionId
  for (let attempt = 1; !sessionId; attempt++) {
    try {
      ({ sessionId } = await call('POST', '/session', {
        capabilities: { alwaysMatch: { browserName: 'wry', 'tauri:options': { application: BIN } } },
      }, 30000))
    } catch (e) {
      if (attempt === 3 || !/aborted due to timeout|fetch failed/.test(e.message)) throw e
      retried(`starting the app: ${e.message}`)
      spawnSync('pkill', ['-f', BIN])
      await sleep(1000)
    }
  }
  const app = new App(sessionId)
  await app.find('nav[aria-label="Main"], button[aria-label="Menu"]')
  // Keep console errors and unhandled rejections so a failed step can report them.
  await app.run(`
    window.__e2eErrors = []
    const keep = m => window.__e2eErrors.push(String(m).slice(0, 300))
    const error = console.error.bind(console)
    console.error = (...a) => { keep(a.map(x => x && x.message || x).join(' ')); error(...a) }
    addEventListener('error', e => keep(e.message))
    addEventListener('unhandledrejection', e => keep(e.reason && e.reason.message || e.reason))
    // Toasts vanish after a few seconds; keep their text too.
    new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => {
      const t = n.nodeType === 1 && n.closest && (n.matches('[data-sonner-toast]') ? n : n.querySelector('[data-sonner-toast]'))
      if (t) keep('toast: ' + t.textContent)
    }))).observe(document.body, { childList: true, subtree: true })`)
  if (firstRun === 'accept') {
    const { ok } = await app.ipc('get_capture_settings')
    if (ok && !ok.asked) {
      await app.clickCss('[aria-labelledby="first-run-capture-title"] input[type="checkbox"]')
      await app.clickButton('Turn on capture')
      await app.waitFor('the first-run card to close', `return !document.querySelector('[aria-labelledby="first-run-capture-title"]')`)
    }
  }
  return app
}

/** The X clipboard (the harness runs under Xvfb with xclip). */
export function readClipboard() {
  return spawnSync('xclip', ['-o', '-selection', 'clipboard'], { encoding: 'utf8' }).stdout
}

export function writeClipboard(text) {
  // xclip keeps serving the selection from a background child, so don't wait on its output pipes.
  spawnSync('xclip', ['-i', '-selection', 'clipboard'], { input: text, stdio: ['pipe', 'ignore', 'ignore'] })
}

/**
 * Puts `text` on the X clipboard together with extra `formats`, as a password manager does, and
 * resolves once the clipboard is taken. The owner keeps serving until another program copies.
 */
export function writeClipboardWithFormats(text, formats) {
  const owner = spawn('python3', [new URL('./clip_owner.py', import.meta.url).pathname, text, ...formats], { stdio: ['ignore', 'pipe', 'inherit'] })
  owner.unref()
  return new Promise((resolve, reject) => {
    owner.stdout.once('data', () => { owner.stdout.destroy(); resolve() })
    owner.once('exit', code => reject(new Error(`clip_owner.py exited with ${code} before owning the clipboard`)))
  })
}

/** Puts a PNG picture on the X clipboard, as copying an image in another app does. */
export function writeClipboardImage(png) {
  spawnSync('xclip', ['-i', '-selection', 'clipboard', '-t', 'image/png'], { input: png, stdio: ['pipe', 'ignore', 'ignore'] })
}

/** A solid-colour PNG of `w`×`h` pixels; the colour makes each picture distinct. */
export function png(w, h, [r, g, b]) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0 })
  const crc = buf => { let c = ~0; for (const x of buf) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return ~c >>> 0 }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body))
    return Buffer.concat([len, body, sum])
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3).map((_, i) => [r, g, b][i % 3])])
  const pixels = deflateSync(Buffer.concat(Array(h).fill(row)))
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', pixels), chunk('IEND', Buffer.alloc(0))])
}

/**
 * Presses a global shortcut on the X display, as a person does in any app: the modifiers held, then the
 * key. (`xdotool key ctrl+alt+j` in one go does not reach the app's key grab under Xvfb.)
 */
export function pressKeys(...keys) {
  const key = keys.pop()
  for (const step of [...keys.map(m => ['keydown', m]), ['key', key], ...keys.reverse().map(m => ['keyup', m])]) {
    const out = spawnSync('xdotool', step, { encoding: 'utf8' })
    if (out.status !== 0) throw new Error(`xdotool ${step.join(' ')}: ${out.stderr}`)
  }
}

/** Starts the binary directly, as a person opening the app does; returns its exit status. */
export function openAgain(...args) {
  return spawnSync(BIN, args, { timeout: 20000 }).status
}

/** How many PromptPro processes are running. */
export function running() {
  const out = spawnSync('pgrep', ['-fc', BIN], { encoding: 'utf8' }).stdout.trim()
  return Number(out || 0)
}

/**
 * Opens a native dialog with `open` and presses its `button` (for example "Cancel" or "OK"),
 * found through the accessibility tree like a screen reader would (tests/e2e-app/press.py).
 * With `path`, a file chooser gets that path typed in first.
 */
export async function answerDialog(button, open, path) {
  const press = new Promise(ok => {
    const p = spawn('python3', [resolve('tests/e2e-app/press.py'), button, ...(path ? [path] : [])], { stdio: 'inherit' })
    p.on('exit', code => ok(code))
  })
  await open()
  if ((await press) !== 0) throw new Error(`no native dialog with a "${button}" button opened`)
}
