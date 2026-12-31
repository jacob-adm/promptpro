// The app window and the Dock menu on macOS, driven through accessibility (see ax.mjs).
// Run by ci/macos/run.sh, which builds PromptPro.app.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { allScreens, answerFirstRun, commandKey, deckHotkey, dockChooseUntil, dockClick, dockMenu, drag, focusApp, focusedWindow, focusFinder, frame, frontmost, keysIn, movePointer, moveWindow, press, screenAt, texts, waitForText, windows } from './ax.mjs'

const APP = process.env.PROMPTPRO_APP
const HOME = mkdtempSync('/tmp/ppm-') // short: the app's single-instance socket lives under HOME
const env = { ...process.env, HOME }
let app
const sleep = ms => new Promise(r => setTimeout(r, ms))

before(async () => {
  assert.ok(APP, 'set PROMPTPRO_APP to the built PromptPro.app')
  const others = spawnSync('pgrep', ['-x', 'PromptPro'], { encoding: 'utf8' }).stdout.trim()
  assert.equal(others, '', 'quit PromptPro first: the Dock checks find the app by name')
  app = spawn(join(APP, 'Contents/MacOS/PromptPro'), [], { env, stdio: 'ignore' })
  await answerFirstRun(app.pid) // the card is modal: the main window shows only once it is answered
  await waitForText(app.pid, t => t.includes('Prompts'), 'the main window')
  await new Promise(r => setTimeout(r, 2000)) // let the launch activation, and its focus event, finish
  focusApp(app.pid)
})

after(async () => {
  if (app && app.exitCode === null) {
    const exited = new Promise(r => app.once('exit', r))
    app.kill()
    await exited
  }
  rmSync(HOME, { recursive: true, force: true, maxRetries: 5 })
})

/** Sends one native-messaging request to the helper in the bundle, as the browser extension does. */
function askHelper(request) {
  const body = Buffer.from(JSON.stringify(request))
  const head = Buffer.alloc(4)
  head.writeUInt32LE(body.length)
  const out = spawnSync(join(APP, 'Contents/MacOS/promptpro-host'), { env, input: Buffer.concat([head, body]), timeout: 15000 })
  assert.equal(out.status, 0, `helper failed: ${out.stderr}`)
  return JSON.parse(out.stdout.subarray(4, 4 + out.stdout.readUInt32LE(0)).toString())
}

test('W-92 on macOS: a prompt saved through the extension helper appears within two seconds while another app is in front', async () => {
  const text = `Saved in the browser ${Date.now()}`
  focusFinder() // the user is in the browser
  await new Promise(r => setTimeout(r, 2000)) // a refresh from the app's earlier focus finishes first
  assert.equal(askHelper({ type: 'save_prompt', text, category: 'Browser' }).status, 'ok')
  await new Promise(r => setTimeout(r, 2000))
  assert.ok(texts(app.pid).includes(text), 'the list does not show the prompt two seconds after it was saved')
})

test('W-85 Use the macOS Dock menu', async () => {
  assert.deepEqual(dockMenu(app.pid), ['New Prompt', 'Command Deck', 'Pause Clipboard Capture'])

  await press(app.pid, 'Settings')
  await waitForText(app.pid, t => !t.includes('Create New Prompt'), 'the Settings page')
  await dockChooseUntil(app.pid, 'New Prompt', () => texts(app.pid).includes('Create New Prompt'), 'the new prompt form')

  await dockChooseUntil(app.pid, 'Pause Clipboard Capture', () => dockMenu(app.pid)[2] === 'Resume Clipboard Capture', 'capture to pause')
  await dockChooseUntil(app.pid, 'Resume Clipboard Capture', () => dockMenu(app.pid)[2] === 'Pause Clipboard Capture', 'capture to resume')

  assert.ok(!windows(app.pid).includes('PromptPro Command Deck'))
  await dockChooseUntil(app.pid, 'Command Deck', () => windows(app.pid).includes('PromptPro Command Deck'), 'the Command Deck window')
})

test('W-100 Drag the Command Deck, click another app and it goes away, and it reopens where it was left', async () => {
  const DECK = 'PromptPro Command Deck'
  if (!windows(app.pid).includes(DECK)) await dockChooseUntil(app.pid, 'Command Deck', () => windows(app.pid).includes(DECK), 'the Command Deck window')
  const before = frame(app.pid, DECK)
  const grip = [before.x + before.w / 2, before.y + 8] // the drag strip across the top
  // Toward the middle of the screen the Deck is on, so neither the pointer nor the window meets a
  // screen edge (an edge stops the drag short), wherever the Deck opened.
  const screen = screenAt(grip)
  const dx = before.x + before.w / 2 < screen.x + screen.w / 2 ? 160 : -160
  const dy = before.y + before.h / 2 < screen.y + screen.h / 2 ? 90 : -90
  const target = [grip[0] + dx, grip[1] + dy]
  drag(grip, target)
  let after = frame(app.pid, DECK)
  for (let i = 0; i < 20 && Math.abs(after.x - before.x - dx) > 4; i++) { await sleep(150); after = frame(app.pid, DECK) }
  assert.ok(Math.abs(after.x - before.x - dx) <= 4 && Math.abs(after.y - before.y - dy) <= 4,
    `the Deck did not follow the drag: ${JSON.stringify({ before, after })}`)

  focusFinder()
  for (let i = 0; i < 20 && windows(app.pid).includes(DECK); i++) await sleep(150)
  assert.ok(!windows(app.pid).includes(DECK), 'the Deck stayed on screen after another app was clicked')

  await dockChooseUntil(app.pid, 'Command Deck', () => windows(app.pid).includes(DECK), 'the Command Deck window again')
  const reopened = frame(app.pid, DECK)
  assert.ok(Math.abs(reopened.x - after.x) <= 4 && Math.abs(reopened.y - after.y) <= 4,
    `the Deck did not reopen where it was left: ${JSON.stringify({ after, reopened })}`)
})

/** Quits the running copy and starts a new one, in which the Command Deck has not been opened yet. */
async function startAgain(...args) {
  if (app.exitCode === null && app.signalCode === null) {
    const exited = new Promise(r => app.once('exit', r))
    app.kill()
    await exited
  }
  app = spawn(join(APP, 'Contents/MacOS/PromptPro'), args, { env, stdio: 'ignore' })
  if (args.length) return
  await waitForText(app.pid, t => t.includes('Prompts'), 'the main window')
  await sleep(2000)
  focusApp(app.pid)
}
const waitUntil = async (check, what, ms = 6000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) {
    try {
      if (check()) return
    } catch (e) {
      // System Events can answer "Invalid index" for a moment while a window closes. It says the same when
      // PromptPro is gone, so that is checked, and the wait goes on only while it runs.
      if (!String(e.message).includes('Invalid index')) throw e
      assert.equal(app.exitCode ?? app.signalCode, null, `PromptPro quit while waiting for ${what}`)
      console.log(`System Events did not list PromptPro, which is running, while waiting for ${what}`)
    }
  }
  throw new Error(`timed out waiting for ${what}`)
}

test('W-152 Close the main window: PromptPro keeps running, its Dock icon opens the window again, the hotkey works, and Command+Q quits', async () => {
  await startAgain()
  const { w, h } = frame(app.pid, 'PromptPro')
  commandKey(app.pid, 'w')
  await sleep(2000)
  assert.equal(app.exitCode, null, 'closing the main window quit PromptPro')
  assert.deepEqual(windows(app.pid), [])

  dockClick(app.pid)
  await waitUntil(() => windows(app.pid).includes('PromptPro'), 'the main window after a click on the Dock icon')
  await waitForText(app.pid, t => t.includes('Prompts'), 'the list in the new window')
  const again = frame(app.pid, 'PromptPro')
  assert.deepEqual([again.w, again.h], [w, h], 'the window came back at another size')

  // Closed again, with another app in front: the hotkey still opens the Deck.
  commandKey(app.pid, 'w')
  await waitUntil(() => !windows(app.pid).includes('PromptPro'), 'the main window to close again')
  focusFinder()
  deckHotkey()
  await waitUntil(() => windows(app.pid).includes('PromptPro Command Deck'), 'the Command Deck, opened with its hotkey')

  const exited = new Promise(r => app.once('exit', r))
  commandKey(app.pid, 'q')
  await Promise.race([exited, sleep(6000)])
  assert.notEqual(app.exitCode, null, 'Command+Q did not quit PromptPro')
})

test('W-152 Started from the launcher action that opens the Deck, a click on the Dock icon shows the main window', async () => {
  await startAgain('--deck')
  await waitForText(app.pid, () => windows(app.pid).includes('PromptPro Command Deck'), 'the Command Deck')
  await sleep(1500)
  assert.ok(!windows(app.pid).includes('PromptPro'), 'the main window is hidden at first')
  dockClick(app.pid)
  await waitUntil(() => windows(app.pid).includes('PromptPro'), 'the main window after a click on the Dock icon')
})

test('W-153 With the main window on another screen, the Command Deck opens with the keyboard', async t => {
  const [first, other] = allScreens()
  if (!other) return t.skip('this Mac has one screen')
  const DECK = 'PromptPro Command Deck'
  await startAgain()
  moveWindow(app.pid, 'PromptPro', [other.x + 60, other.y + 60])
  for (let i = 1; i <= 4; i++) {
    movePointer([first.x + first.w / 2, first.y + first.h / 2])
    focusFinder()
    deckHotkey()
    await waitUntil(() => windows(app.pid).includes(DECK), `the Command Deck, opening ${i}`)
    await sleep(700)
    assert.equal(focusedWindow(app.pid), DECK, `opening ${i}: the keyboard is not with the Command Deck`)
    keysIn(frontmost(), { code: 53 }) // Escape reaches the Deck only when it has the keyboard
    await waitUntil(() => !windows(app.pid).includes(DECK), `Escape to close the Command Deck, opening ${i}`)
  }
})
