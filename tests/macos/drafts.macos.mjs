// An unsaved prompt survives Cmd+Q and relaunch. Run by ci/macos/run.sh, which builds PromptPro.app.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { answerFirstRun, clearEditor, commandKey, editorText, focusApp, typeInEditor, waitForText } from './ax.mjs'

const APP = process.env.PROMPTPRO_APP
const HOME = mkdtempSync('/tmp/ppd-')
const env = { ...process.env, HOME }
const OWN = 'Unsaved draft survives quit'
const DRAFT = `${OWN} 7341`
let app

async function launch() {
  app = spawn(join(APP, 'Contents/MacOS/PromptPro'), [], { env, stdio: 'ignore' })
  // A new install asks about clipboard capture first; the relaunch does not.
  const seen = await waitForText(app.pid, t => t.includes('Prompts') || t.includes('Keep what you copy?'), 'the main window')
  if (seen.includes('Keep what you copy?')) await answerFirstRun(app.pid)
  await waitForText(app.pid, t => t.includes('Prompts'), 'the main window')
  await new Promise(r => setTimeout(r, 2000))
  focusApp(app.pid)
}

async function waitForEditor(check, what) {
  let seen = null
  for (const end = Date.now() + 15000; Date.now() < end; await new Promise(r => setTimeout(r, 400))) {
    seen = editorText(app.pid)
    if (check(seen)) return seen
  }
  throw new Error(`timed out waiting for ${what}; the editor holds ${JSON.stringify(seen)}`)
}

/** Empties the editor, which drops the draft, and quits as a person does, so the removal reaches the disk. */
async function dropDraft() {
  clearEditor(app.pid)
  await waitForEditor(v => v === '', 'the emptied editor')
  await new Promise(r => setTimeout(r, 500))
  const exited = new Promise(r => app.once('exit', r))
  commandKey(app.pid, 'q')
  await exited
}

after(async () => {
  if (app && app.exitCode === null) {
    const exited = new Promise(r => app.once('exit', r))
    app.kill()
    await exited
  }
  rmSync(HOME, { recursive: true, force: true, maxRetries: 5 })
})

test('a prompt typed but not saved is back after Cmd+Q and relaunch', async () => {
  assert.ok(APP, 'set PROMPTPRO_APP to the built PromptPro.app')
  assert.equal(spawnSync('pgrep', ['-x', 'PromptPro'], { encoding: 'utf8' }).stdout.trim(), '', 'quit PromptPro first')
  await launch()
  // WebKit keeps drafts by app identifier in the real home folder, not in HOME, so a draft can be left from an
  // earlier run. Only this check's own text is dropped; any other draft is the user's, and fails the check.
  if (await waitForEditor(v => v === '' || v?.startsWith(OWN), 'an empty editor') !== '') {
    await dropDraft()
    await launch()
    await waitForEditor(v => v === '', 'an empty editor')
  }
  typeInEditor(app.pid, DRAFT)
  await waitForEditor(v => v === DRAFT, 'the typed draft')
  await new Promise(r => setTimeout(r, 500))
  const exited = new Promise(r => app.once('exit', r))
  commandKey(app.pid, 'q')
  await exited
  await launch()
  await waitForEditor(v => v === DRAFT, 'the draft after relaunch')
  await dropDraft()
})
