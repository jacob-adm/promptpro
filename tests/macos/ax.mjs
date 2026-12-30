// Drives a running PromptPro through macOS accessibility (System Events, JavaScript for Automation).
// The process running the tests needs Accessibility permission (System Settings > Privacy & Security).
import { spawnSync } from 'node:child_process'

/** Runs `body` as JXA with `pid` and `arg` in scope and returns its JSON result. */
function jxa(body, pid, arg = '') {
  const script = `function run(argv) {
    const se = Application('System Events')
    const pid = Number(argv[0]), arg = argv[1]
    const proc = () => se.processes.whose({ unixId: pid })[0]
    const walk = (el, visit) => { visit(el); let kids = []; try { kids = el.uiElements() } catch (e) {} ; kids.forEach(k => walk(k, visit)) }
    const dockTile = () => {
      const tiles = se.processes.byName('Dock').lists[0].uiElements().filter(t => t.name() === 'PromptPro')
      if (tiles.length !== 1) throw new Error(tiles.length + ' PromptPro tiles in the Dock; quit other copies of PromptPro')
      return tiles[0]
    }
    const openDockMenu = () => { // the Dock can be slow to show the menu, for example just after an app quits
      const tile = dockTile()
      for (let i = 0; i < 3; i++) {
        tile.actions.byName('AXShowMenu').perform()
        for (let j = 0; j < 20; j++) { if (tile.menus.length > 0) return tile.menus[0]; delay(0.15) }
      }
      throw new Error('the PromptPro Dock menu did not open')
    }
    return JSON.stringify((() => { ${body} })())
  }`
  const out = spawnSync('osascript', ['-l', 'JavaScript', '-e', script, String(pid), arg], { encoding: 'utf8', timeout: 30000 })
  if (out.status !== 0) throw new Error(`osascript failed: ${out.stderr.trim()}`)
  return JSON.parse(out.stdout)
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

/** Every piece of text shown in the app's windows. */
export const texts = pid => jxa(`
  const out = []
  proc().windows().forEach(w => walk(w, e => { try { if (e.role() === 'AXStaticText') out.push(String(e.value())) } catch (x) {} }))
  return out`, pid)

/** The titles of the app's windows. */
export const windows = pid => jxa(`return proc().windows.name()`, pid)

/** What the accessibility tree holds, for a failure message: window names, and the roles and titles found. */
export const describe = pid => JSON.stringify(jxa(`
  const p = proc(), roles = {}, titled = []
  p.windows().forEach(w => walk(w, e => { try { const r = e.role(); roles[r] = (roles[r] || 0) + 1
    if (['AXLink', 'AXButton'].includes(r) && titled.length < 30) titled.push(r + ':' + e.title() + '|' + e.description()) } catch (x) {} }))
  return { frontmost: p.frontmost(), windows: p.windows.name(), roles, titled }`, pid))

/** Waits until `check(texts)` holds, polling the window text. */
export async function waitForText(pid, check, what, ms = 15000) {
  let seen = []
  for (const end = Date.now() + ms; Date.now() < end; await sleep(400)) {
    try {
      seen = texts(pid)
    } catch (e) {
      // A process System Events has not listed yet answers "Invalid index"; keep waiting for it.
      if (!String(e.message).includes('Invalid index')) throw e
      continue
    }
    if (check(seen)) return seen
  }
  throw new Error(`timed out waiting for ${what}; the window shows: ${JSON.stringify(seen.slice(0, 40))}; ${describe(pid)}`)
}

/** Focuses the prompt editor's text area and types `arg` into it, as a person does. */
export const typeInEditor = (pid, text) => jxa(`
  let area
  proc().windows().forEach(w => walk(w, e => { try { if (!area && e.role() === 'AXTextArea') area = e } catch (x) {} }))
  if (!area) throw new Error('no text area in the window')
  const p = proc()
  p.frontmost = true
  area.focused = true
  delay(0.3)
  if (!p.frontmost()) throw new Error('PromptPro is not frontmost; not typing into another app')
  se.keystroke(arg)
  return true`, pid, text)

/** Empties the prompt editor. It is focused first: without that, Command+A selects nothing in it. */
export const clearEditor = pid => jxa(`
  let area
  proc().windows().forEach(w => walk(w, e => { try { if (!area && e.role() === 'AXTextArea') area = e } catch (x) {} }))
  if (!area) throw new Error('no text area in the window')
  const p = proc()
  p.frontmost = true
  area.focused = true
  delay(0.3)
  if (!p.frontmost()) throw new Error('PromptPro is not frontmost; not typing into another app')
  se.keystroke('a', { using: 'command down' })
  delay(0.3)
  se.keyCode(51) // Backspace
  return true`, pid)

/** The value of the first text area in the app's windows (the prompt editor), or null. */
export const editorText = pid => jxa(`
  let v = null
  proc().windows().forEach(w => walk(w, e => { try { if (v === null && e.role() === 'AXTextArea') v = String(e.value()) } catch (x) {} }))
  return v`, pid)

/** Presses a key with Command held in PromptPro, refusing if another app is in front. */
export const commandKey = (pid, key) => jxa(`
  const p = proc()
  p.frontmost = true
  delay(0.3)
  if (!p.frontmost()) throw new Error('PromptPro is not frontmost; not sending a shortcut to another app')
  se.keystroke(arg, { using: 'command down' })
  return true`, pid, key)

/** Types into the app named `name` (`text`, or a key code with `code`, with optional `modifiers`), refusing
 * if another app is in front: a stray keystroke must never land in someone's terminal or editor. */
export const keysIn = (name, { text, code, modifiers = [] }) => jxa(`
  const { name, text, code, modifiers } = JSON.parse(arg)
  const front = se.processes.whose({ frontmost: true })[0].name()
  if (front !== name) throw new Error(name + ' is not frontmost (' + front + ' is); not typing')
  // An empty modifier list makes JXA drop the key, so it is passed only when there are modifiers.
  const opts = modifiers.length ? [{ using: modifiers.map(m => m + ' down') }] : []
  if (code !== undefined) se.keyCode(code, ...opts)
  else se.keystroke(text, ...opts)
  return true`, 0, JSON.stringify({ name, text, code, modifiers }))

/** Brings the app named `name` to the front and waits until it is. */
export const bringToFront = name => jxa(`
  for (let i = 0; i < 40; i++) { se.processes.byName(arg).frontmost = true; delay(0.1); if (se.processes.byName(arg).frontmost()) { delay(0.4); return true } }
  throw new Error(arg + ' did not come to the front')`, 0, name)

/** The title of the app's focused window, or null. */
export const focusedWindow = pid => jxa(`try { return proc().attributes.byName('AXFocusedWindow').value().name() } catch (e) { return null }`, pid)

/** Raises the app's window titled `arg` and makes it the focused window, as clicking its title bar does. */
export const raiseWindow = (pid, title) => jxa(`
  const w = proc().windows.byName(arg)
  w.actions.byName('AXRaise').perform()
  try { w.attributes.byName('AXMain').value = true } catch (e) {}
  delay(0.3)
  return proc().attributes.byName('AXFocusedWindow').value().name()`, pid, title)

/** The name of the frontmost app. */
export const frontmost = () => jxa(`return se.processes.whose({ frontmost: true })[0].name()`, 0)

/** Presses the link or button titled (or, by its aria-label, described as) `title` in one of the app's windows. The accessibility tree can lag
 * behind the page for a moment, so look again for up to 10 s before giving up. */
export async function press(pid, title) {
  for (const end = Date.now() + 10000; ; await sleep(400)) {
    const done = jxa(`
      let hit
      proc().windows().forEach(w => walk(w, e => { try { if (!hit && ['AXLink', 'AXButton'].includes(e.role()) && (e.title() === arg || e.description() === arg)) hit = e } catch (x) {} }))
      if (!hit) return false
      hit.actions.byName('AXPress').perform()
      return true`, pid, title)
    if (done) return
    if (Date.now() > end) throw new Error(`nothing to press titled ${title}; ${describe(pid)}`)
  }
}

/** Every retry is printed as a test diagnostic, so a run that needed one says so. */
export const retried = why => console.log(`retried: ${why}`)

/** Chooses `label` in the Dock menu and waits until `done()` holds. A click on a Dock menu that has just
 * closed does nothing and reports nothing, so if nothing happens in 6 s, choose again, once. */
export async function dockChooseUntil(pid, label, done, what) {
  for (let attempt = 1; ; attempt++) {
    dockChoose(pid, label)
    for (const end = Date.now() + 6000; Date.now() < end; await sleep(300)) if (done()) return
    if (attempt === 2) throw new Error(`choosing "${label}" in the Dock menu: timed out waiting for ${what}`)
    retried(`"${label}" in the Dock menu changed nothing`)
  }
}

/** Makes Finder the frontmost app, and waits until it is, so PromptPro's window has lost focus. */
export const focusFinder = () => jxa(`
  Application('Finder').activate()
  for (let i = 0; i < 40; i++) { if (se.processes.byName('Finder').frontmost()) { delay(0.5); return true } delay(0.1) }
  throw new Error('Finder did not come to the front')`, 0)

/** Makes PromptPro the frontmost app, and waits until it is, so its window has gained focus. */
export const focusApp = pid => jxa(`
  for (let i = 0; i < 40; i++) { proc().frontmost = true; delay(0.1); if (proc().frontmost()) { delay(0.5); return true } }
  throw new Error('PromptPro did not come to the front')`, pid)

/** The labels of PromptPro's own items in its Dock menu. */
export const dockMenu = pid => jxa(`
  const names = openDockMenu().menuItems.name()
  se.keyCode(53) // Escape closes the menu
  return names.slice(0, names.findIndex(n => !n))`, pid) // up to the first separator

/** Opens PromptPro's Dock menu and chooses `label`. */
export const dockChoose = (pid, label) => jxa(`
  openDockMenu().menuItems.byName(arg).click()
  return true`, pid, label)

/** A new install asks about clipboard capture first: answers "Turn on capture", as a person would. */
export async function answerFirstRun(pid) {
  await waitForText(pid, t => t.includes('Keep what you copy?'), 'the first-run capture card')
  await press(pid, 'Turn on capture')
  await waitForText(pid, t => !t.includes('Keep what you copy?'), 'the first-run capture card to close')
}

/** The position and size, in points, of the app's window titled `title`. */
export const frame = (pid, title) => jxa(`
  const w = proc().windows().find(w => w.name() === arg)
  return w ? { x: w.position()[0], y: w.position()[1], w: w.size()[0], h: w.size()[1] } : null`, pid, title)

/** Drags the mouse from one screen point to another with real mouse events, as a person does. */
export const drag = (from, to) => jxa(`
  ObjC.import('CoreGraphics')
  const [from, to] = JSON.parse(arg)
  const post = (type, p) => { $.CGEventPost(0, $.CGEventCreateMouseEvent(null, type, { x: p[0], y: p[1] }, 0)); delay(0.03) }
  post(5, from) // mouse moved
  post(1, from) // left mouse down
  for (let i = 1; i <= 20; i++) post(6, [from[0] + (to[0] - from[0]) * i / 20, from[1] + (to[1] - from[1]) * i / 20]) // dragged
  post(2, to) // left mouse up
  return true`, 0, JSON.stringify([from, to]))

/** The screen (x, y, w, h in points, top-left origin as accessibility reports) that holds point `p`. */
export const screenAt = p => jxa(`
  ObjC.import('AppKit')
  const [px, py] = JSON.parse(arg)
  const screens = $.NSScreen.screens, mainH = screens.objectAtIndex(0).frame.size.height
  for (let i = 0; i < screens.count; i++) {
    const f = screens.objectAtIndex(i).frame
    const s = { x: f.origin.x, y: mainH - f.origin.y - f.size.height, w: f.size.width, h: f.size.height }
    if (px >= s.x && px < s.x + s.w && py >= s.y && py < s.y + s.h) return s
  }
  return null`, 0, JSON.stringify(p))

/** Clicks PromptPro's icon in the Dock. */
export const dockClick = pid => jxa(`
  dockTile().actions.byName('AXPress').perform()
  return true`, pid)

/** Every screen (x, y, w, h in points, top-left origin as accessibility reports). */
export const allScreens = () => jxa(`
  ObjC.import('AppKit')
  const screens = $.NSScreen.screens, mainH = screens.objectAtIndex(0).frame.size.height, out = []
  for (let i = 0; i < screens.count; i++) {
    const f = screens.objectAtIndex(i).frame
    out.push({ x: f.origin.x, y: mainH - f.origin.y - f.size.height, w: f.size.width, h: f.size.height })
  }
  return out`, 0)

/** Moves the app's window titled `title` so its top-left corner is at `at`. */
export const moveWindow = (pid, title, at) => jxa(`
  const { title, at } = JSON.parse(arg)
  proc().windows.byName(title).position = at
  delay(0.3)
  return true`, pid, JSON.stringify({ title, at }))

/** Moves the mouse pointer to a screen point. */
export const movePointer = to => jxa(`
  ObjC.import('CoreGraphics')
  const [x, y] = JSON.parse(arg)
  $.CGEventPost(0, $.CGEventCreateMouseEvent(null, 5, { x, y }, 0))
  delay(0.2)
  return true`, 0, JSON.stringify(to))

/** Presses the Command Deck's hotkey, Command+Shift+Space, in whichever app is in front. */
export const deckHotkey = () => jxa(`
  se.keyCode(49, { using: ['command down', 'shift down'] })
  return true`, 0)
