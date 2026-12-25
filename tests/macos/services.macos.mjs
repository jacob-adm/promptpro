// The macOS Services menu item "PromptPro: Save Selection as Prompt", which Terminal, iTerm2 and other
// apps offer for selected text. The test hands a selection to the Service with NSPerformService, the call
// the Services menu makes, so macOS routes it to the running app; choosing it in a menu is checked by hand.
// Run by ci/macos/run.sh, which builds PromptPro.app.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { answerFirstRun, waitForText } from './ax.mjs'

const APP = process.env.PROMPTPRO_APP
const HOME = mkdtempSync('/tmp/pps-') // short: the app's single-instance socket lives under HOME
const DB = join(HOME, 'Library/Application Support/com.promptpro.dev/promptpro.db')
const SERVICE = 'PromptPro: Save Selection as Prompt'
const LSREGISTER = '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister'
const sleep = ms => new Promise(r => setTimeout(r, ms))
let app

/** Hands `text` to the Service on a private pasteboard, as the Services menu does with a selection. */
const performService = text => {
  const r = spawnSync('osascript', ['-l', 'JavaScript', '-e', `ObjC.import('AppKit')
    const pb = $.NSPasteboard.pasteboardWithUniqueName
    pb.declareTypesOwner($([$.NSPasteboardTypeString]), $())
    pb.setStringForType($(${JSON.stringify(text)}), $.NSPasteboardTypeString)
    $.NSPerformService($(${JSON.stringify(SERVICE)}), pb)`], { encoding: 'utf8', timeout: 60000 })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout.trim(), 'true', `macOS did not perform the Service: ${r.stdout}${r.stderr}`)
}

const sql = query => spawnSync('sqlite3', [DB, query], { encoding: 'utf8' }).stdout.trim()
const quote = s => `'${s.replace(/'/g, "''")}'`
const categoryOf = text => sql(`SELECT category FROM prompts WHERE text = ${quote(text)}`)
const promptCount = () => Number(sql('SELECT count(*) FROM prompts'))

async function waitForCategory(text) {
  for (let i = 0; i < 40 && categoryOf(text) === ''; i++) await sleep(250)
  return categoryOf(text)
}

before(async () => {
  assert.ok(APP, 'set PROMPTPRO_APP to the built PromptPro.app')
  // Register this build's Services, as copying the app into Applications does.
  assert.equal(spawnSync(LSREGISTER, ['-f', APP]).status, 0, 'lsregister failed')
  spawnSync('/System/Library/CoreServices/pbs', ['-update'])
  app = spawn(join(APP, 'Contents/MacOS/PromptPro'), [], { env: { ...process.env, HOME }, stdio: 'ignore' })
  await answerFirstRun(app.pid)
  await waitForText(app.pid, t => t.includes('Prompts'), 'the main window')
})

after(async () => {
  if (app && app.exitCode === null) {
    const exited = new Promise(r => app.once('exit', r))
    app.kill()
    await exited
  }
  // Leave no Service behind that points at a build folder.
  spawnSync(LSREGISTER, ['-u', APP])
  spawnSync('/System/Library/CoreServices/pbs', ['-update'])
  rmSync(HOME, { recursive: true, force: true, maxRetries: 5 })
})

test('the bundle declares the Service for plain text', () => {
  const r = spawnSync('plutil', ['-extract', 'NSServices', 'json', '-o', '-', join(APP, 'Contents/Info.plist')], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  const [service, ...rest] = JSON.parse(r.stdout)
  assert.equal(rest.length, 0)
  assert.equal(service.NSMenuItem.default, SERVICE)
  assert.equal(service.NSMessage, 'saveSelection')
  assert.equal(service.NSPortName, 'PromptPro')
  assert.deepEqual(service.NSSendTypes, ['public.utf8-plain-text'])
})

test('W-148 Services menu: a selection is saved trimmed under Saved, and the open list shows it', async () => {
  const text = `Summarize this log ${Date.now()}`
  performService(`  ${text}\n`)
  assert.equal(await waitForCategory(text), 'Saved', 'the selection was not saved under Saved')
  await waitForText(app.pid, t => t.includes(text), 'the saved prompt in the open list')
})

test('W-148 Services menu: a selection that looks like a secret is not saved', async () => {
  const before = promptCount()
  performService(`export OPENAI_API_KEY=sk-proj-AbC123dEf456GhI789jKl012MnO345pQr${Date.now() % 1000}`)
  // The next ordinary selection is saved, so the Service was running when the secret was refused.
  const text = `After the secret ${Date.now()}`
  performService(text)
  assert.equal(await waitForCategory(text), 'Saved')
  assert.equal(promptCount(), before + 1, 'the secret was saved')
})

test('W-148 Services menu: an empty selection is not saved', async () => {
  const before = promptCount()
  performService(' \n\t ')
  const text = `After the empty selection ${Date.now()}`
  performService(text)
  assert.equal(await waitForCategory(text), 'Saved')
  assert.equal(promptCount(), before + 1, 'the empty selection was saved')
})
