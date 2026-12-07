// The app window and the Dock menu on macOS, driven through accessibility (see ax.mjs).
// Run by ci/macos/run.sh, which builds PromptPro.app.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { answerFirstRun, dockChooseUntil, dockMenu, drag, focusApp, focusFinder, frame, press, screenAt, texts, waitForText, windows } from './ax.mjs'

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

test('W-92 on macOS: a prompt saved through the extension helper appears when the app regains focus', async () => {
  const text = `Saved in the browser ${Date.now()}`
  focusFinder() // the user is in the browser
  await new Promise(r => setTimeout(r, 2000)) // a refresh from the app's earlier focus finishes first
  assert.equal(askHelper({ type: 'save_prompt', text, category: 'Browser' }).status, 'ok')
  await new Promise(r => setTimeout(r, 2000))
  assert.ok(!texts(app.pid).includes(text), 'the list reloaded before the window regained focus')
  focusApp(app.pid)
  await waitForText(app.pid, t => t.includes(text), text)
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
