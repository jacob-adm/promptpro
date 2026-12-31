// Screenshot suite for the Chrome extension: its side panel, and the in-page picker, toasts and inserted
// text on a plain local web page, from the real extension linked to the real, built app and the same demo
// library as the main-window suite. Each image is saved plain and annotated, in light and dark, as
// ext-<name>--<mode>.png and ext-<name>--<mode>--annotated.png. Not part of the gate; run it with
//   E2E_FILES=tests/e2e-app/screenshots.extension.shots.mjs E2E_SCALE=2 E2E_ARTIFACTS=<dir> ci/e2e/run.sh . <commit>
// The side panel is captured as its own page at a side panel's size; the web page at 1280 by 800.
// The extension has one look of its own and does not follow the system's light or dark setting, so the
// themes are set as the system sets them, with the emulated colour scheme: the demo page and the key follow it.
// A marker whose control cannot be found fails the run.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { launch, resetData, startDriver, stopDriver } from './app.mjs'
import { EXTENSION_ID, clipboardHolds, devtools, focusBox, openExtension, sleep, writeClipboard } from './chromium.mjs'
import { FIND, OUT, STILL, THEMES, annotate } from './screenshots.render.mjs'
import { seed } from './screenshots.seed.mjs'
import { EXT_SHOTS, NO_APP_SHOTS } from './screenshots.extension.notes.mjs'

before(startDriver)
after(stopDriver)

const PANEL = [400, 820]
const PAGE = [1280, 800]
const PORT = 9333 // openExtension's default DevTools port

/** Notes each step in shots-progress.log beside the images, so a run that stops says where. */
function step(what) {
  const line = `${new Date().toISOString().slice(11, 19)} ${what}\n`
  process.stderr.write(`# ${line}`)
  try { mkdirSync(OUT, { recursive: true }); appendFileSync(join(OUT, '..', 'shots-progress.log'), line) } catch { /* the log is only a help */ }
}

/** Fails, rather than waits for ever, when Chromium does not answer. */
function within(promise, what, ms = 30000) {
  let timer
  const late = new Promise((_, fail) => { timer = setTimeout(() => fail(new Error(`no answer in ${ms / 1000} s to ${what}`)), ms) })
  return Promise.race([promise, late]).finally(() => clearTimeout(timer))
}
const send = (conn, method, params = {}) => within(conn.call(method, params), method)

/** Runs a WebDriver-style script body, which reads its arguments as arguments[0] and on, over DevTools. */
const run = (conn, body, ...args) => within(conn.value(`(function () { ${body} }).apply(null, ${JSON.stringify(args)})`), 'a page script')

/** Polls `expression` in `conn` until it is true. */
async function until(conn, expression, what) {
  for (let i = 0; i < 60; i++) {
    if (await conn.value(expression)) return
    await sleep(250)
  }
  assert.fail(`timed out waiting for ${what}`)
}

/** The size the page is laid out and captured at, in CSS pixels, at device scale 2. */
async function size(conn, [width, height]) {
  const r = await send(conn, 'Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: false })
  assert.ok(!r.error, `cannot set the page size: ${JSON.stringify(r.error)}`)
  await until(conn, `innerWidth === ${width} && innerHeight === ${height}`, `the page at ${width} by ${height}`)
}

/**
 * Starts the browser with the extension. GDK_SCALE is left out, as the gate starts Chromium: the shots set their
 * own device scale. Docker's /dev/shm is 64 MB, too small for frames of a page at twice its size (captures of the
 * page stopped answering at random), so Chromium keeps them in /tmp instead.
 */
async function browserOn(profile) {
  const env = { ...process.env }
  delete env.GDK_SCALE
  return within(openExtension(profile, { env, args: ['--no-sandbox', '--disable-dev-shm-usage'] }), 'starting Chromium with the extension', 60000)
}

/** A second DevTools connection to the side panel page openExtension opened, for sizing and capturing it. */
async function panelPage() {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const t = list.find(t => t.type === 'page' && t.url === `chrome-extension://${EXTENSION_ID}/sidepanel/sidepanel.html`)
  assert.ok(t, `no side panel page in ${JSON.stringify(list.map(t => t.url))}`)
  return within(devtools(t.webSocketDebuggerUrl), 'connecting to the side panel page')
}

// A plain, generic page to use the extension on: a meeting note to select from and a message box to type into.
const STYLE = `<style>
  :root{color-scheme:light dark;--bg:#f5f6f8;--card:#fff;--ink:#1d2330;--muted:#5d6575;--line:#d8dce4;--accent:#2f6fde}
  @media (prefers-color-scheme: dark){:root{--bg:#15171c;--card:#1f2229;--ink:#e6e8ee;--muted:#9aa1ae;--line:#353a46;--accent:#6c9cf0}}
  body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,sans-serif}
  header{display:flex;gap:28px;align-items:center;padding:16px 40px;border-bottom:1px solid var(--line);background:var(--card)}
  header b{font-size:18px} header span{color:var(--muted)}
  main{max-width:860px;margin:32px auto;padding:0 40px}
  article{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:20px 26px;margin-bottom:26px}
  h2{margin:0 0 8px;font-size:20px} .meta{color:var(--muted);font-size:14px;margin:0 0 10px}
  label{display:block;font-weight:600;margin-bottom:8px}
  textarea{display:block;width:100%;height:200px;box-sizing:border-box;padding:12px 14px;font:inherit;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--ink);resize:none}
  button{margin-top:12px;padding:8px 18px;border:0;border-radius:8px;background:var(--accent);color:#fff;font:inherit}
</style>`
const NOTES_PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Team notes</title>${STYLE}</head><body>
  <header><b>Team notes</b><span>Notes</span><span>Messages</span><span>Calendar</span></header>
  <main><article><h2>Weekly sync</h2><p class="meta">Tuesday, 10:00</p>
  <p>Ship the release on Thursday once the tests pass. <span id="pick">Ana owns the changelog, and Ben checks the installer on a clean machine.</span>
  The demo moves to next week.</p></article>
  <label for="box">Message to the team</label><textarea id="box" placeholder="Write a message"></textarea><button>Send</button></main></body></html>`
const ACCOUNT_PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Online banking</title>${STYLE}</head><body>
  <header><b>Online banking</b><span>Accounts</span><span>Payments</span><span>Payroll</span></header>
  <main><article><h2>Payroll</h2><p class="meta">Business account</p>
  <p><span id="pick">Next payroll run on 28 December from the account ending 0091.</span> Twelve payments are waiting for approval.</p></article></main></body></html>`

async function demoSite() {
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end(req.url.startsWith('/account') ? ACCOUNT_PAGE : NOTES_PAGE)
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  return server
}

/** The toast the extension shows on the page, in a closed shadow root that only DevTools sees into. */
async function toast(page) {
  const { root } = (await send(page, 'DOM.getDocument', { depth: -1, pierce: true })).result
  let node = null
  const cls = n => { const a = n.attributes ?? []; const i = a.indexOf('class'); return i >= 0 && i % 2 === 0 ? a[i + 1].split(/\s+/) : [] }
  const walk = n => {
    if (node) return
    if (cls(n).includes('promptpro-toast')) { node = n; return }
    for (const c of [...(n.children ?? []), ...(n.shadowRoots ?? [])]) walk(c)
  }
  walk(root)
  if (!node) return null
  const text = (node.children ?? []).filter(c => c.nodeType === 3).map(c => c.nodeValue).join('')
  const box = await send(page, 'DOM.getBoxModel', { nodeId: node.nodeId })
  if (!box.result) return { visible: false, text }
  const q = box.result.model.border
  return { visible: cls(node).includes('visible'), text, x: q[0], y: q[1], w: q[2] - q[0], h: q[5] - q[1] }
}

/** What the notes' setups use to drive the side panel, the page and the picker. */
function context({ app, browser, panel, url }) {
  const ctx = {
    app, browser, panel, url, page: null, picker: null,
    // The side panel helpers wait on DevTools without a limit: each gets one here, and says what it was doing.
    ui: Object.fromEntries(Object.entries(browser.ui).map(([k, f]) => [k, typeof f !== 'function' ? f
      : (...a) => { step(`  ui.${k} ${JSON.stringify(a).slice(0, 80)}`); return within(Promise.resolve(f(...a)), `ui.${k}(${JSON.stringify(a).slice(0, 80)})`, 60000) }])),
    front: which => send(which === 'panel' ? panel : ctx.page, 'Page.bringToFront'),
    /** Opens `path` on the demo site in a new tab beside the side panel's, which becomes the active tab. */
    openPage: async path => {
      ctx.page = await browser.openTab(`${url}${path}`)
      await fitWindow(ctx.page, PAGE)
      await size(ctx.page, PAGE)
    },
    /** Clicks the page's message box and empties it, so Insert and the picker type there. */
    focusBox: async () => {
      await ctx.front('page')
      await focusBox(ctx.page)
    },
    boxHas: text => until(ctx.page, `document.querySelector('#box').value.includes(${JSON.stringify(text)})`, `${JSON.stringify(text)} in the page's text box`),
    /** Types `text` into the side panel's nth variable field. */
    fillPanel: async (n, text) => {
      await panel.value(`(() => { const f = document.querySelectorAll('.var-field')[${n}]; f.focus(); f.select() })()`)
      await send(panel, 'Input.insertText', { text })
    },
    /** Puts `text` on the clipboard and grabs it into the stream. */
    grab: async text => {
      const count = await panel.value(`document.querySelectorAll('.stream-card').length`)
      writeClipboard(text)
      await clipboardHolds(text)
      await ctx.ui.click('#btn-grab-clipboard')
      await ctx.ui.until(`document.querySelectorAll('.stream-card').length === ${count + 1}`, `grabbing ${JSON.stringify(text)}`)
    },
    /** Opens the picker on the active tab, as its shortcut does, and connects to its frame. */
    openPicker: async () => {
      await ctx.front('page')
      const worker = await browser.worker()
      try {
        await worker.value(`chrome.tabs.query({ active: true, lastFocusedWindow: true }).then(([t]) => onContextMenuClicked({ menuItemId: 'promptpro_open_picker' }, t))`)
      } finally {
        worker.close()
      }
      ctx.picker = await browser.pickerFrame()
      await ctx.pickerUntil(`document.querySelectorAll('.promptpro-item').length >= 1`, 'the prompts in the picker')
    },
    pickerUntil: (expression, what) => until(ctx.picker, expression, `${what} in the picker`),
    pickerType: async text => {
      await ctx.picker.value(`(() => { const s = document.querySelector('.promptpro-search-input'); s.focus(); s.select() })()`)
      await send(ctx.picker, 'Input.insertText', { text })
    },
    pickerKey: async key => {
      const code = { Enter: 13, ArrowDown: 40, ArrowUp: 38, Escape: 27 }[key]
      for (const type of ['keyDown', 'keyUp']) await send(ctx.picker, 'Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code })
    },
    pickerFill: async (n, text) => {
      await ctx.picker.value(`(() => { const f = document.querySelectorAll('.promptpro-var-field input')[${n}]; f.focus(); f.select() })()`)
      await send(ctx.picker, 'Input.insertText', { text })
    },
    pickerClick: css => ctx.picker.value(`document.querySelector(${JSON.stringify(css)}).click()`),
    closePicker: async () => {
      ctx.picker?.close()
      ctx.picker = null
      await until(ctx.page, `!document.querySelector('iframe[title="PromptPro"]')`, 'the picker to close')
    },
    /**
     * Selects the page's #pick text and runs the right-click Save Selection item's own function, as Chromium
     * calls it for that selection; `address` is the tab's address as the menu would pass it (the page's own
     * by default). Waits for the toast whose text holds `expect`.
     */
    saveSelection: async (address, expect) => {
      await ctx.front('page')
      const text = await ctx.page.value(`(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('#pick'))
        const s = getSelection(); s.removeAllRanges(); s.addRange(r); return s.toString() })()`)
      const worker = await browser.worker()
      try {
        const [tab] = await worker.value(`chrome.tabs.query({ active: true, lastFocusedWindow: true })`)
        await worker.value(`onContextMenuClicked({ menuItemId: 'promptpro_save_selection', selectionText: ${JSON.stringify(text)} }, { id: ${tab.id}, url: ${JSON.stringify(address ?? tab.url)} })`)
      } finally {
        worker.close()
      }
      let t = null
      for (let i = 0; i < 40 && !(t?.visible && t.text.includes(expect)); i++) { await sleep(100); t = await toast(ctx.page) }
      assert.ok(t?.visible && t.text.includes(expect), `no toast with ${JSON.stringify(expect)} on the page: ${JSON.stringify(t)}`)
      await sleep(350) // its slide-in, which the page's styles cannot stop
    },
  }
  return ctx
}

/** Each marker's box, from the side panel, the page, the picker's frame (laid over the whole page) or the toast. */
async function markers(ctx, shot, conn) {
  const boxes = []
  for (const n of shot.notes) {
    if (n.at.toast) {
      const t = await toast(ctx.page)
      boxes.push(t?.visible ? t : { missing: `the toast (${JSON.stringify(t)})` })
    } else {
      const where = n.at.in === 'picker' ? ctx.picker : conn
      boxes.push(where ? (await run(where, FIND, [n.at]))[0] : { missing: 'the picker is not open' })
    }
  }
  const missing = boxes.map((b, i) => b.missing && `${shot.name} marker ${i + 1} (${shot.notes[i].title}): ${b.missing}`).filter(Boolean)
  assert.deepEqual(missing, [], 'every marker finds its control')
  return boxes
}

/** The target id of the page `conn` is connected to. */
async function targetOf(conn) {
  const own = await send(conn, 'Target.getTargetInfo')
  if (own.result?.targetInfo?.targetId) return own.result.targetInfo.targetId
  const href = await within(conn.value('location.href'), 'the page address', 5000)
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`, { signal: AbortSignal.timeout(5000) })).json()
  return list.find(t => t.type === 'page' && t.url === href)?.id
}

/** Sends one command to the browser itself rather than to a page. */
async function toBrowser(method, params) {
  const version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`, { signal: AbortSignal.timeout(5000) })).json()
  const b = await within(devtools(version.webSocketDebuggerUrl), 'the browser connection', 5000)
  try { return await send(b, method, params) } finally { b.close() }
}

/**
 * Makes the window that shows `conn` big enough for the page's size. Tabs opened over DevTools can open in a new
 * window at the default 1050 pixels wide, and a page laid out wider than its window never gives
 * Page.captureScreenshot a frame.
 */
async function fitWindow(conn, [width, height]) {
  const { result } = await toBrowser('Browser.getWindowForTarget', { targetId: await targetOf(conn) })
  assert.ok(result?.windowId, 'no window for the page')
  const before = JSON.stringify(result.bounds)
  if (result.bounds.width < width + 100 || result.bounds.height < height + 160) {
    await toBrowser('Browser.setWindowBounds', { windowId: result.windowId, bounds: { windowState: 'normal' } })
    await toBrowser('Browser.setWindowBounds', { windowId: result.windowId, bounds: { left: 0, top: 0, width: width + 120, height: height + 200 } })
  }
  const after = (await toBrowser('Browser.getWindowForTarget', { targetId: await targetOf(conn) })).result
  step(`window ${result.windowId} was ${before}, now ${JSON.stringify(after.bounds)}`)
}

/** Captures the page as it is shown. */
async function screenshot(conn, label) {
  const r = await within(conn.call('Page.captureScreenshot', { format: 'png' }), 'Page.captureScreenshot', 20000)
  assert.ok(r.result?.data, `${label}: no screenshot (${JSON.stringify(r.error)})`)
  return Buffer.from(r.result.data, 'base64')
}

/** Takes the shot in both themes from one state; false if a toast it needs was gone before the end. */
async function capture(ctx, shot) {
  const conn = shot.on === 'panel' ? ctx.panel : ctx.page
  const frames = [conn, ...(shot.on === 'page' && ctx.picker ? [ctx.picker] : [])]
  const [w, h] = shot.size ?? (shot.on === 'panel' ? PANEL : PAGE)
  await send(conn, 'Page.bringToFront')
  for (const f of frames) await run(f, STILL, true)
  // The side panel's own short messages come and go; the page's toast is in its own shadow root and stays.
  await run(ctx.panel, `if (!document.getElementById('shots-quiet')) { const s = document.createElement('style'); s.id = 'shots-quiet'
    s.textContent = '#toast-container{display:none!important}'; document.head.appendChild(s) } return true`)
  await send(conn, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 }) // no hover left from the last click
  await sleep(400)
  const takes = []
  for (const mode of THEMES) {
    for (const f of frames) await send(f, 'Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: mode }] })
    await sleep(150)
    step(`${shot.name} ${mode}`)
    const png = await screenshot(conn, `${shot.name} ${mode}`)
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [w * 2, h * 2], `${shot.name}: the screenshot's size in pixels`)
    takes.push([mode, png, await markers(ctx, shot, conn)])
  }
  if (shot.notes.some(n => n.at.toast) && !(await toast(ctx.page))?.visible) return false
  mkdirSync(OUT, { recursive: true })
  for (const [mode, png, boxes] of takes) {
    writeFileSync(join(OUT, `ext-${shot.name}--${mode}.png`), png)
    annotate(png, boxes, { ...shot, size: [w, h] }, mode, join(OUT, `ext-${shot.name}--${mode}--annotated.png`))
  }
  return true
}

async function shoot(ctx, shot) {
  for (let attempt = 1; ; attempt++) {
    step(`${shot.name} setup`)
    await within(shot.setup(ctx), `${shot.name} setup`, 120000)
    step(`${shot.name} capture`)
    if (await capture(ctx, shot)) break
    assert.ok(attempt < 3, `${shot.name}: the toast was gone before both themes were captured`)
    await sleep(3000) // the toast's own timer, so the next one starts fresh
  }
  if (shot.teardown) {
    step(`${shot.name} teardown`)
    await within(shot.teardown(ctx), `${shot.name} teardown`, 120000)
  }
}

/** The key's copy is short and plain: no colons, and a note fits in 110 characters. */
function checkCopy(shots) {
  for (const s of shots) {
    for (const t of [s.title, s.subtitle, ...s.notes.flatMap(n => [n.title, n.text])]) assert.ok(!t.includes(':'), `${s.name}: a colon in ${JSON.stringify(t)}`)
    for (const n of s.notes) assert.ok(n.text.length <= 110, `${s.name}: ${n.title} is ${n.text.length} characters`)
  }
}

test('screenshots: the Chrome extension with the desktop app, light and dark', async () => {
  checkCopy([...EXT_SHOTS, ...NO_APP_SHOTS])
  resetData()
  const chromium = join(homedir(), '.config/chromium')
  rmSync(chromium, { recursive: true, force: true })
  mkdirSync(chromium, { recursive: true }) // installed, so the app registers its helper for it
  const app = await launch()
  const server = await demoSite()
  let browser, panel
  try {
    step('seeding the demo library')
    await seed(app)
    step('opening the extension')
    const manifest = join(chromium, 'NativeMessagingHosts/com.promptpro.host.json')
    for (let i = 0; i < 60; i++) {
      try { readFileSync(manifest); break } catch { await sleep(250) }
    }
    step(`helper registered ${(() => { try { readFileSync(manifest); return 'yes' } catch { return 'no' } })()}`)
    browser = await browserOn(chromium)
    step('connecting to the side panel')
    panel = await panelPage()
    step('sizing the side panel')
    await fitWindow(panel, PANEL)
    await size(panel, PANEL)
    const ctx = context({ app, browser, panel, url: `http://127.0.0.1:${server.address().port}/` })
    for (const shot of EXT_SHOTS) await shoot(ctx, shot)
  } finally {
    panel?.close()
    await browser?.close()
    await app.quit()
    server.close()
    try { rmSync(chromium, { recursive: true, force: true, maxRetries: 5 }) } catch { /* never hide the run's own error */ }
  }
})

test('screenshots: the Chrome extension without the desktop app, light and dark', async () => {
  // A browser profile with no helper registered: the extension keeps everything in its own storage.
  const profile = mkdtempSync(join(tmpdir(), 'promptpro-shots-no-helper-'))
  let browser, panel
  try {
    browser = await browserOn(profile)
    panel = await panelPage()
    await fitWindow(panel, PANEL)
    await size(panel, PANEL)
    const ctx = context({ app: null, browser, panel, url: null })
    for (const shot of NO_APP_SHOTS) await shoot(ctx, shot)
  } finally {
    panel?.close()
    await browser?.close()
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5 }) } catch { /* never hide the run's own error */ }
  }
})
