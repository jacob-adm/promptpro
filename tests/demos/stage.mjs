// Sets up a screen with the real app, the real extension and a browser whose developer tools are docked at the bottom,
// for the demo videos. Runs in the demo image (tests/demos/Dockerfile) on its own X display; nothing from the host is visible there.
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, startDriver, stopDriver } from '../e2e-app/app.mjs'
import { EXTENSION_ID, devtools, sleep } from '../e2e-app/chromium.mjs'

export { sleep }
export const SCALE = 1.25
const x = (...args) => execFileSync('xdotool', args.map(String), { encoding: 'utf8' }).trim()
export const shot = file => execFileSync('import', ['-window', 'root', file])
export const poll = async (get, what, tries = 80) => {
  let last = ''
  for (let i = 0; i < tries; i++) { const v = await get().catch(e => { last = `; last error: ${e.message}`; return null }); if (v) return v; await sleep(250) }
  throw new Error(`timed out waiting for ${what}${last}`)
}

let at = [960, 400]
/** Moves the pointer the way a hand does: slow at both ends. */
export async function move(to, ms = 700) {
  const [a, b] = at, steps = Math.max(8, Math.round(ms / 16))
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, e = t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2
    x('mousemove', Math.round(a + (to[0] - a) * e), Math.round(b + (to[1] - b) * e))
    await sleep(12)
  }
  at = to
}
export async function click(to, ms) { await move(to, ms); await sleep(180); x('click', 1) }
/** Turns the wheel over a place, a notch at a time. */
export async function scroll(to, notches) { await move(to); for (let i = 0; i < notches; i++) { x('click', 5); await sleep(260) } }
export const key = k => x('key', k)

/** The app with the demo library, started and out of the way. */
export async function startApp() {
  mkdirSync(join(homedir(), '.config/chromium'), { recursive: true })
  mkdirSync(join(homedir(), '.mozilla'), { recursive: true })
  await startDriver()
  const app = await launch()
  await app.seeText('Prompts')
  const contextId = (await app.ipc('get_contexts')).ok[0].id
  // A small library of made-up prompts, none pinned, so that a new one is on top.
  for (const [text, category] of [
    ['Test plan\n\nWrite test steps for this feature. Start with what can go wrong.\n\n{{clipboard}}', 'Testing'],
    ['Release note\n\nWrite a short release note for these changes, for people who use the product.\n\n{{clipboard}}', 'Writing'],
    ['Explain an error\n\nExplain this error message in plain words and suggest the most likely fix:\n\n{{clipboard}}', 'Debugging'],
    ['Bug report\n\nTurn these notes into a bug report with steps, expected result and actual result:\n\n{{clipboard}}', 'Testing'],
  ]) {
    const made = await app.ipc('create_prompt', { input: { text, category, contextId } })
    if (!made.ok) throw new Error(`cannot create a demo prompt: ${JSON.stringify(made)}`)
    await sleep(1100)
  }
  return { app, stop: async () => { await app.quit(); stopDriver() } }
}
export const minimize = name => { for (const id of x('search', '--onlyvisible', '--name', name).split('\n').filter(Boolean)) x('windowminimize', id) }

/** Chrome with the extension, its side panel and its developer tools tab, all opened by real clicks and keys. */
export async function chrome(url) {
  const profile = join(homedir(), '.config/chromium'), port = 9333
  mkdirSync(join(profile, 'Default'), { recursive: true })
  writeFileSync(join(profile, 'Default/Preferences'), JSON.stringify({
    browser: { window_placement: { left: 0, top: 0, right: 1536, bottom: 864, maximized: true } },
    devtools: { preferences: { uiTheme: '"dark"', 'ui-theme': '"dark"', currentDockState: '"bottom"', 'inspector-view.split-view-state': JSON.stringify({ horizontal: { size: 330 } }), 'InspectorView.splitViewState': JSON.stringify({ horizontal: { size: 330 } }) } },
    // The dark theme everywhere, as the extension's side panel has it.
    signin: { allowed: false, allowed_on_next_startup: false },
    extensions: { pinned_extensions: [EXTENSION_ID] },
  }))
  const ext = resolve('chrome-extension')
  const proc = spawn('demo-chromium', ['--no-sandbox', '--test-type', '--no-first-run', '--no-default-browser-check', '--disable-infobars', '--force-dark-mode', '--start-maximized', `--force-device-scale-factor=${SCALE}`,
    '--disable-features=Translate,MediaRouter,DisableLoadExtensionCommandLineSwitch', '--password-store=basic', `--user-data-dir=${profile}`, `--load-extension=${ext}`, `--remote-debugging-port=${port}`, '--remote-allow-origins=*', url], { stdio: 'ignore' })
  const list = async () => (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
  const target = part => poll(async () => { const t = (await list()).find(t => t.url.includes(part)); return t && devtools(t.webSocketDebuggerUrl) }, part)
  return { name: 'chrome', proc, list, target, close: () => proc.kill() }
}

/** Where a page's own area starts on the screen, asked with a real pointer move: frames do not know it themselves. */
export async function origin(conn, probe) {
  await conn.value(`(window.__at = null, addEventListener('mousemove', e => { window.__at = [e.clientX, e.clientY] }), 1)`)
  x('mousemove', probe[0] - 3, probe[1]); x('mousemove', probe[0], probe[1])
  await sleep(300)
  const p = await poll(() => conn.value('window.__at'), 'a pointer move', 20)
  return [probe[0] - p[0] * SCALE, probe[1] - p[1] * SCALE]
}
/** The middle of an element on the screen. */
export async function middle(conn, start, expression) {
  const r = await conn.value(`(() => { const r = (${expression}).getBoundingClientRect(); return [r.x, r.y, r.width, r.height] })()`)
  return [Math.round(start[0] + (r[0] + r[2] / 2) * SCALE), Math.round(start[1] + (r[1] + r[3] / 2) * SCALE)]
}

export const ICON = [1734, 79] // PromptPro's button in the toolbar, while its side panel is closed

/** Opens the side panel, the developer tools and their PromptPro tab, by click and key. `say` gets a text and a box for each step. */
async function openBoth(b, tab, say) {
  await say?.('Click PromptPro in the toolbar to open your prompts.', [ICON[0] - 22, ICON[1] - 22, 44, 44])
  await click(ICON, say ? 700 : 150)
  say?.done(); if (say) await move([ICON[0] - 240, 330], 500)
  const side = await b.target('/sidepanel/'); await sleep(1300)
  await say?.('Press F12 and choose the PromptPro tab.')
  key('F12')
  const tools = await b.target('devtools://')
  await sleep(say ? 1800 : 3000)
  if (!tab) {
    const start = await origin(tools, [500, 950])
    const r = await tools.value(`(() => { let hit; const walk = n => { if (n.id && /^tab-.*PromptPro$/.test(n.id)) hit = n; for (const c of n.children || []) walk(c); if (n.shadowRoot) walk(n.shadowRoot) }; walk(document.body); const r = hit.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()`)
    tab = [Math.round(start[0] + r[0] * SCALE), Math.round(start[1] + r[1] * SCALE)]
  }
  await click(tab, say ? 800 : 200)
  const panel = await b.target('/devtools/panel.html'); await sleep(1000)
  return { side, panel, tab }
}

/**
 * The browser on `url`, ready to record. Everything is opened and closed once before, to learn where it is on the screen;
 * `open(say)` then opens it for the recording and returns the page, the tab and the side panel to work with.
 */
export async function chromeStage(url) {
  const b = await chrome(url)
  const conn = await b.target('/checkout')
  await sleep(1500)
  const first = await openBoth(b)
  const at = { page: await origin(conn, [500, 600]), panel: await origin(first.panel, [500, 950]), side: await origin(first.side, [1700, 500]) }
  key('F12'); await sleep(700)
  await click([1891, 133], 150); await sleep(1200) // the side panel's own close button
  await conn.value('(location.reload(), 1)'); await sleep(1500)
  return { ...b, open: async say => {
    const now = await openBoth(b, first.tab, say)
    return { ...b, page: frame(conn, at.page), panel: frame(now.panel, at.panel), side: frame(now.side, at.side) }
  } }
}

/** A page or frame with its place on the screen: finds, clicks and reads its elements. */
export function frame(conn, start) {
  const el = css => css.startsWith('(') ? css : `document.querySelector(${JSON.stringify(css)})`
  return {
    conn, start, value: e => conn.value(e),
    click: async (css, ms) => click(await middle(conn, start, el(css)), ms),
    until: (e, what) => poll(() => conn.value(e), what),
    /** The element's place on the screen, for a highlight: x, y, width, height. */
    box: async css => { const r = await conn.value(`(() => { const r = (${el(css)}).getBoundingClientRect(); return [r.x, r.y, r.width, r.height] })()`); return [start[0] + r[0] * SCALE, start[1] + r[1] * SCALE, r[2] * SCALE, r[3] * SCALE].map(Math.round) },
  }
}

/** Records the whole screen to `file`, and notes when each text and highlight is on. */
export async function record(file) {
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'x11grab', '-framerate', '30', '-draw_mouse', '1', '-video_size', '1920x1080', '-i', process.env.DISPLAY, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '12', '-pix_fmt', 'yuv420p', `${file}.raw.mkv`], { stdio: ['pipe', 'inherit', 'inherit'] })
  const notes = []
  await sleep(1200)
  const t0 = Date.now() - 1200, now = () => (Date.now() - t0) / 1000
  let open = null
  const end = () => { if (open) { open.to = now(); open = null } }
  return {
    /** Shows `text` until the next one; `box` outlines a place on the screen. Waits long enough to read it. */
    say: async (text, { box, hold } = {}) => { end(); open = { text, box, from: now() }; notes.push(open); await sleep(hold ?? Math.max(2200, 1100 + text.length * 48)) },
    still: name => shot(`/out/${name}.png`),
    hush: end,
    stop: async () => { end(); await sleep(400); ff.stdin.write('q'); await new Promise(r => ff.on('exit', r)); writeFileSync(`${file}.json`, JSON.stringify({ length: now(), notes }, null, 1)) },
  }
}

/** Types into whatever has the focus, one key at a time. */
export const typeText = text => execFileSync('xdotool', ['type', '--delay', '45', text])
/** Puts the app's window in front, with its top left corner at `x0`, `y0`. */
export function showApp(x0, y0, w, h) {
  const id = x('search', '--name', '^PromptPro$').split('\n').filter(Boolean).pop()
  x('windowmap', id); x('windowactivate', '--sync', id); x('windowsize', id, w, h); x('windowmove', id, x0, y0)
}
