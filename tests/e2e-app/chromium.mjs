// Drives Chromium with the PromptPro extension over the DevTools protocol, for the Linux end-to-end tests
// (tests/e2e-app), the macOS checks (tests/macos) and the Windows trial (tests/windows). Clicks and keys are real
// input events; the clipboard is the system one (xclip on Linux, pbcopy and pbpaste on macOS, PowerShell on Windows).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { resolve } from 'node:path'

export const EXTENSION_ID = readFileSync('src-tauri/src/native_host.rs', 'utf8').match(/EXTENSION_ID: &str = "([a-p]{32})"/)[1]
const mac = process.platform === 'darwin'
const windows = process.platform === 'win32'
const powershell = (script, input) => spawnSync('powershell.exe', ['-NoProfile', '-Command', script], { encoding: 'utf8', input }).stdout

export function readClipboard() {
  // Windows keeps line ends as CR LF on the clipboard, whatever a program wrote.
  if (windows) return powershell('[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); [Console]::Out.Write((Get-Clipboard -Raw))').replace(/\r\n/g, '\n')
  return mac ? spawnSync('pbpaste', { encoding: 'utf8' }).stdout
    : spawnSync('xclip', ['-o', '-selection', 'clipboard'], { encoding: 'utf8' }).stdout
}

export function writeClipboard(text) {
  if (windows) {
    powershell('[Console]::InputEncoding = [Text.UTF8Encoding]::new($false); Set-Clipboard ([Console]::In.ReadToEnd())', text)
    return
  }
  // xclip keeps serving the selection from a background child, so don't wait on its output pipes.
  if (mac) spawnSync('pbcopy', { input: text })
  else spawnSync('xclip', ['-i', '-selection', 'clipboard'], { input: text, stdio: ['pipe', 'ignore', 'ignore'] })
}

export const sleep = ms => new Promise(r => setTimeout(r, ms))

/** A DevTools connection over `send`; feed it each incoming message. `evaluate` awaits promises and returns values. */
function session(send, close) {
  let id = 0
  const replies = new Map()
  const events = []
  const receive = m => {
    if (m.id === undefined) events.push(m)
    else { replies.get(m.id)?.(m); replies.delete(m.id) }
  }
  const call = (method, params = {}) => new Promise(r => {
    replies.set(++id, r)
    send({ id, method, params })
  })
  const evaluate = expression => call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  /** Evaluates and returns the value, failing on an exception. */
  const value = async expression => {
    const reply = await evaluate(expression)
    assert.ok(reply.result && !reply.result.exceptionDetails, JSON.stringify(reply))
    return reply.result.result.value
  }
  return { call, evaluate, value, events, close, receive }
}

/** Connects to one DevTools target (a tab or a worker) by its WebSocket URL. */
export async function devtools(url) {
  const ws = new WebSocket(url)
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail })
  const conn = session(m => ws.send(JSON.stringify(m)), () => ws.close())
  ws.onmessage = e => conn.receive(JSON.parse(e.data))
  return conn
}

/** Targets over --remote-debugging-port: listed and opened through its HTTP endpoints. */
function portTargets(port) {
  return {
    list: async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()),
    connect: t => devtools(t.webSocketDebuggerUrl),
    open: async url => devtools((await (await fetch(`http://127.0.0.1:${port}/json/new?${url}`, { method: 'PUT' })).json()).webSocketDebuggerUrl),
  }
}

/**
 * Targets over --remote-debugging-pipe (fds 3 and 4), one flat session per target. Branded Chrome loads an
 * unpacked extension only this way (Extensions.loadUnpacked), and then needs no debugging port at all.
 */
function pipeTargets(proc) {
  const out = proc.stdio[3]
  const sessions = new Map()
  const root = session(m => out.write(JSON.stringify(m) + '\0'), () => {})
  let buf = ''
  proc.stdio[4].on('data', d => {
    buf += d
    for (let i; (i = buf.indexOf('\0')) >= 0; buf = buf.slice(i + 1)) {
      const m = JSON.parse(buf.slice(0, i))
      ;(m.sessionId ? sessions.get(m.sessionId) : root)?.receive(m)
    }
  })
  const connect = async t => {
    const { result } = await root.call('Target.attachToTarget', { targetId: t.targetId ?? t.id, flatten: true })
    assert.ok(result?.sessionId, `cannot attach to ${t.url}`)
    const conn = session(m => out.write(JSON.stringify({ ...m, sessionId: result.sessionId }) + '\0'),
      () => { sessions.delete(result.sessionId); root.call('Target.detachFromTarget', { sessionId: result.sessionId }) })
    sessions.set(result.sessionId, conn)
    await conn.call('Runtime.runIfWaitingForDebugger')
    return conn
  }
  return {
    root,
    list: async () => (await root.call('Target.getTargets')).result.targetInfos,
    connect,
    open: async url => connect({ targetId: (await root.call('Target.createTarget', { url })).result.targetId, url }),
  }
}

/**
 * Starts Chromium on `profile` with the unpacked extension and opens its side panel page as a tab.
 * On Linux, Chromium reads NativeMessagingHosts from its profile folder, so the test uses the
 * default ~/.config/chromium that the app registers its helper in, like a real user's browser.
 * `browser` picks the executable; `pipe` drives it over the DevTools pipe instead of a port, which
 * branded Google Chrome needs: it ignores --load-extension, so the extension is loaded over the pipe.
 */
export async function openExtension(profile, { port = 9333, args = ['--no-sandbox'], env = process.env,
  browser = process.env.E2E_CHROMIUM ?? 'e2e-chromium', pipe = false } = {}) {
  const ext = resolve('chrome-extension')
  const proc = pipe
    ? spawn(browser, [...args, '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`,
      '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', 'about:blank'], { env, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] })
    : spawn(browser, [...args, '--no-first-run', `--user-data-dir=${profile}`,
      `--load-extension=${ext}`, `--disable-extensions-except=${ext}`, `--remote-debugging-port=${port}`, 'about:blank'], { env, stdio: 'ignore' })
  const targets = pipe ? pipeTargets(proc) : portTargets(port)
  if (pipe) {
    const loaded = await targets.root.call('Extensions.loadUnpacked', { path: ext })
    assert.equal(loaded.result?.id, EXTENSION_ID, `the browser did not load the extension: ${JSON.stringify(loaded)}`)
  }
  const page = `chrome-extension://${EXTENSION_ID}/sidepanel/sidepanel.html`
  let panel
  for (let i = 0; i < 60 && !panel; i++) {
    try {
      if ((await targets.list()).some(t => t.url.startsWith(`chrome-extension://${EXTENSION_ID}/`))) panel = await targets.open(page)
    } catch { /* not up yet */ }
    if (!panel) await sleep(500)
  }
  assert.ok(panel, 'Chromium did not load the PromptPro extension')
  const evaluate = panel.evaluate
  // The new tab starts on about:blank; wait for the whole side panel page and its extension APIs.
  let ready = false
  for (let i = 0; i < 40 && !ready; i++) {
    ready = (await evaluate(`location.href.startsWith('chrome-extension://') && document.readyState === 'complete' && !!globalThis.chrome?.runtime?.sendMessage`)).result?.result?.value === true
    if (!ready) await sleep(250)
  }
  assert.ok(ready, `the side panel page did not load at ${page}`)
  /** Sends one message to the extension's background worker, as its side panel does. */
  const send = async message => {
    const reply = await evaluate(`new Promise(r => chrome.runtime.sendMessage(${JSON.stringify(message)}, r))`)
    assert.ok(reply.result && !reply.result.exceptionDetails, JSON.stringify(reply))
    return reply.result.result.value
  }
  /** Opens `url` in a new tab, which becomes the active tab, and connects to it. */
  const openTab = async url => {
    const conn = await targets.open(url)
    await conn.call('Runtime.enable') // reports each script world, including the extension's page script
    // Painted too: a click sent before the first paint can hit nothing.
    for (let i = 0; i < 40; i++) {
      const loaded = (await conn.evaluate(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete' && performance.getEntriesByType('paint').length > 0`)).result?.result?.value === true
      const pageScript = conn.events.some(e => e.method === 'Runtime.executionContextCreated'
        && e.params.context.auxData?.type === 'isolated' && e.params.context.name.startsWith('PromptPro'))
      if (loaded && pageScript) return conn
      await sleep(250)
    }
    assert.fail(`${url} was not loaded and painted with the extension's page script`)
  }
  /** Connects to the extension's background service worker. */
  const worker = async () => {
    const list = await targets.list()
    const sw = list.find(t => t.type === 'service_worker' && t.url.startsWith(`chrome-extension://${EXTENSION_ID}/`))
    assert.ok(sw, `no extension service worker in ${JSON.stringify(list.map(t => t.url))}`)
    return targets.connect(sw)
  }
  const close = async () => {
    panel.close()
    const exited = new Promise(r => proc.once('exit', r))
    proc.kill()
    await exited
  }
  /** Connects to the picker frame (an out-of-process extension frame) once it has loaded. */
  const pickerFrame = async () => {
    for (let i = 0; i < 40; i++) {
      const f = (await targets.list()).find(t => t.url.startsWith(`chrome-extension://${EXTENSION_ID}/picker/picker.html`))
      if (f) return targets.connect(f)
      await sleep(250)
    }
    assert.fail('the picker frame did not open')
  }
  /** Drives the side panel page as a person does: real mouse clicks and typing. */
  await panel.call('Page.enable')
  const ui = {
    value: panel.value,
    /** Brings the side panel to the front, as when a person clicks into it beside the page. */
    front: () => panel.call('Page.bringToFront'),
    /** Moves the pointer from outside the side panel into it. */
    leave: () => panel.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: -5, y: 200 }),
    enter: async () => { for (const x of [-5, 40]) await panel.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: 200 }) },
    /** Shows the side panel `width` CSS pixels wide, as when a person narrows it; with no width, as it was. */
    width: width => width
      ? panel.call('Emulation.setDeviceMetricsOverride', { width, height: 0, deviceScaleFactor: 0, mobile: false })
      : panel.call('Emulation.clearDeviceMetricsOverride'),
    /** Clicks the centre of the first element matching `css` (and, if given, containing `text`). */
    click: async (css, text, prepare = '', held = 0) => {
      let at = null
      let last = null
      for (let i = 0; i < 40 && !at; i++) {
        at = await panel.value(`(() => {
          ${prepare}
          const el = [...document.querySelectorAll(${JSON.stringify(css)})].find(e => e.offsetParent !== null
            && (${JSON.stringify(text ?? null)} === null || e.textContent.includes(${JSON.stringify(text ?? '')})))
          if (!el) return null
          // A tab that is not in front barely runs its animations, so an opening dialog could stand still twice and then move.
          for (const a of document.getAnimations()) {
            if (a.effect?.target?.contains(el) && a.effect.getComputedTiming().endTime !== Infinity) a.finish()
          }
          el.scrollIntoView({ block: 'center' })
          const r = el.getBoundingClientRect()
          const x = r.x + r.width / 2, y = r.y + r.height / 2
          const top = document.elementFromPoint(x, y)
          // A person can only click what is on top: report what covers the control instead.
          if (top !== el && !el.contains(top)) return { covered: (top?.outerHTML ?? 'nothing').slice(0, 200) }
          return [x, y]
        })()`)
        if (!at || at.covered) { if (i < 39) at = null; await sleep(250); continue }
        // A person clicks a control once it has stopped moving: wait out an opening animation.
        const here = at.join(',')
        if (here !== last && i < 39) { last = here; at = null; await sleep(100) }
      }
      assert.ok(at && !at.covered, `cannot click ${css}${text ? ` with ${text}` : ''}: ${at?.covered ? `covered by ${at.covered}` : 'not visible'}`)
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
        const r = await panel.call('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 })
        assert.ok(!r.error, `the click was not delivered: ${JSON.stringify(r.error)}`)
        if (type === 'mousePressed') await sleep(held)
      }
    },
    /** Focuses `css`, selects what is in it and types `text` over it. */
    type: async (css, text) => {
      await panel.value(`(() => { const el = document.querySelector(${JSON.stringify(css)}); el.focus(); el.select?.() })()`)
      await panel.call('Input.insertText', { text })
    },
    /** Waits until `expression` is true in the side panel. */
    until: async (expression, what) => {
      for (let i = 0; i < 40; i++) {
        if (await panel.value(expression)) return
        await sleep(250)
      }
      const state = await panel.value(`({ url: location.href, visible: document.visibilityState, focus: document.hasFocus(),
        modals: [...document.querySelectorAll('[id$="-modal"]')].map(m => m.id + ':' + getComputedStyle(m).display).join(' '),
        // What an open dialog shows: its title and the values in its fields, so a wrong form explains itself.
        open: [...document.querySelectorAll('[id$="-modal"]')].filter(m => getComputedStyle(m).display !== 'none').map(m => ({
          title: m.querySelector('h1, h2, h3')?.textContent ?? '',
          fields: Object.fromEntries([...m.querySelectorAll('input, textarea, select')].map(f => [f.id || f.name || f.className, f.type === 'checkbox' ? f.checked : String(f.value).slice(0, 120)])),
        })),
        cards: [...document.querySelectorAll('.prompt-card')].length,
        toasts: document.querySelector('#toast-container')?.innerText ?? '' })`)
      assert.fail(`timed out waiting for ${what}; side panel: ${JSON.stringify(state)}`)
    },
    /** Clicks `inner` inside the element `expression` returns (a card found by its text, say). */
    // The panel redraws its cards when it becomes visible or prompts change, so the target is found
    // and marked again on every attempt rather than once.
    clickWithin: async (expression, inner, held) => {
      const mark = `t${Math.random().toString(36).slice(2)}`
      await ui.click(`[data-test-target="${mark}"]`, undefined,
        `{ const el = (${expression})?.querySelector(${JSON.stringify(inner)}); if (el) el.dataset.testTarget = ${JSON.stringify(mark)} }`, held)
    },
    /** Presses one key in the side panel, as on a keyboard. */
    key: async name => {
      const codes = { Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38 }
      for (const type of ['keyDown', 'keyUp']) {
        await panel.call('Input.dispatchKeyEvent', { type, key: name, code: name, windowsVirtualKeyCode: codes[name], nativeVirtualKeyCode: codes[name] })
      }
    },
  }
  return { send, openTab, worker, pickerFrame, ui, close }
}

/** A local page with one text box, for the side panel and picker to insert into. */
export async function withPage(fn) {
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end('<!doctype html><title>Chat</title><textarea id="box"></textarea>')
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  try {
    await fn(`http://127.0.0.1:${server.address().port}/`)
  } finally {
    server.close()
  }
}

/** Clicks the page's text box with the mouse and empties it. */
export async function focusBox(page) {
  const [x, y] = await page.value(`(() => { const b = document.querySelector('#box'); b.value = ''; const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()`)
  for (const type of ['mousePressed', 'mouseReleased']) await page.call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
}

export async function boxHolds(page, want) {
  let got = ''
  for (let i = 0; i < 40 && got !== want; i++) {
    got = await page.value(`document.querySelector('#box').value`)
    if (got !== want) await sleep(250)
  }
  assert.equal(got, want)
}

export async function clipboardHolds(want) {
  let got = ''
  for (let i = 0; i < 40 && got !== want; i++) {
    got = readClipboard()
    if (got !== want) await sleep(250)
  }
  assert.equal(got, want)
}

export const cardWith = text => `[...document.querySelectorAll('.prompt-card')].find(c => c.textContent.includes(${JSON.stringify(text)}))`
export const clipWith = text => `[...document.querySelectorAll('.stream-card')].find(c => c.textContent.includes(${JSON.stringify(text)}))`
