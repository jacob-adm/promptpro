// The clipboard on macOS: a clip a password manager marks concealed or transient is not saved, and the
// app's own paste buttons read the clipboard when pressed through accessibility (no real click).
// Run by ci/macos/run.sh, which builds PromptPro.app. Restores the clipboard's text afterwards.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { answerFirstRun, editorText, focusApp, focusFinder, frontmost, keysIn, press, waitForText } from './ax.mjs'

const APP = process.env.PROMPTPRO_APP
const HOME = mkdtempSync('/tmp/ppc-') // short: the app's single-instance socket lives under HOME
const DB = join(HOME, 'Library/Application Support/com.promptpro.dev/promptpro.db')
const env = { ...process.env, HOME }
const sleep = ms => new Promise(r => setTimeout(r, ms))
let app
let saved

const osa = script => {
  const r = spawnSync('osascript', ['-l', 'JavaScript', '-e', script], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout.trim()
}

/** Copies `text` with extra pasteboard `types`, as a password manager does. */
const copyWithTypes = (text, types) => osa(`ObjC.import('AppKit')
  const pb = $.NSPasteboard.generalPasteboard
  pb.clearContents
  pb.setStringForType($(${JSON.stringify(text)}), $.NSPasteboardTypeString)
  for (const t of ${JSON.stringify(types)}) pb.setStringForType($(''), $(t))
  'ok'`)

const inInbox = text => {
  const r = spawnSync('sqlite3', [DB, `SELECT count(*) FROM inbox WHERE text = '${text.replace(/'/g, "''")}'`], { encoding: 'utf8' })
  return r.stdout.trim() === '1'
}

before(async () => {
  assert.ok(APP, 'set PROMPTPRO_APP to the built PromptPro.app')
  saved = spawnSync('pbpaste', { encoding: 'utf8' }).stdout
  app = spawn(join(APP, 'Contents/MacOS/PromptPro'), [], { env, stdio: 'ignore' })
  await answerFirstRun(app.pid) // the card is modal: the main window shows only once it is answered
  await waitForText(app.pid, t => t.includes('Prompts'), 'the main window')
})

after(async () => {
  spawnSync('pbcopy', { input: saved ?? '' })
  if (app && app.exitCode === null) {
    const exited = new Promise(r => app.once('exit', r))
    app.kill()
    await exited
  }
  rmSync(HOME, { recursive: true, force: true, maxRetries: 5 })
})

for (const marker of ['org.nspasteboard.ConcealedType', 'org.nspasteboard.TransientType']) {
  test(`capture on macOS: a clip marked ${marker.split('.').pop()} is not saved`, async () => {
    const marked = `Marked clip ${marker} ${Date.now()}`
    copyWithTypes(marked, [marker])
    await sleep(3000) // the watcher polls every 400 ms
    assert.equal(inInbox(marked), false, 'the marked clip reached the Inbox')

    // The same copy without the marker is saved, so the skip comes from the marker.
    const plain = `Plain clip ${Date.now()}`
    copyWithTypes(plain, [])
    for (let i = 0; i < 30 && !inInbox(plain); i++) await sleep(500)
    assert.equal(inInbox(plain), true, 'the unmarked clip never reached the Inbox')
  })
}

// WebKit lets a page read the clipboard only after a real click and a second click on its own Paste
// button; the app reads it through its backend instead, so an accessibility press is enough.
test('W-119 on macOS: Paste Clipboard puts the clipboard into the text inspector', async () => {
  const text = `Inspect me ${Date.now()}`
  await press(app.pid, 'More ▾')
  await press(app.pid, 'Text inspector')
  spawnSync('pbcopy', { input: text })
  await press(app.pid, 'Paste Clipboard')
  for (const end = Date.now() + 10000; editorText(app.pid) !== text; await sleep(300)) {
    assert.ok(Date.now() < end, `the inspector holds ${JSON.stringify(editorText(app.pid))}, not the clipboard`)
  }
})

test('W-118 on macOS: Add clipboard puts the clipboard into the clip queue', async () => {
  const text = `Queue me ${Date.now()}`
  await press(app.pid, 'Clip queue')
  spawnSync('pbcopy', { input: text })
  await press(app.pid, 'Add clipboard')
  await waitForText(app.pid, t => t.some(s => s.includes(text)), 'the clip in the queue')
})

// Ctrl+Option+K. The hotkey is pressed while Finder is in front, and Finder must stay there.
const HOTKEY = { code: 40, modifiers: ['control', 'option'] }

test('W-145 on macOS: the hotkey adds the clipboard to the clip queue and leaves the other app in front', async () => {
  const text = `Hotkey me ${Date.now()}`
  await press(app.pid, 'Settings')
  await focusApp(app.pid)
  await press(app.pid, 'Record add clipboard to the clip queue')
  await sleep(500)
  keysIn('PromptPro', HOTKEY)
  // Accessibility gives a labelled button's label, not the text in it, so read what was saved.
  const recorded = () => spawnSync('sqlite3', [DB, `SELECT value FROM settings WHERE key = 'clip_queue_hotkey'`], { encoding: 'utf8' }).stdout.trim()
  for (let i = 0; i < 20 && !recorded(); i++) await sleep(300)
  assert.equal(recorded(), 'Ctrl+Alt+K', 'the hotkey field did not record the combo')
  await press(app.pid, 'Clip queue')

  await focusFinder()
  spawnSync('pbcopy', { input: text })
  keysIn('Finder', HOTKEY)
  await waitForText(app.pid, t => t.some(s => s.includes(text)), 'the clip in the queue')
  assert.equal(frontmost(), 'Finder', 'the hotkey took the focus from Finder')
})
