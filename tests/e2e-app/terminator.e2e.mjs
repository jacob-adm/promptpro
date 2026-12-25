// Terminator's right-click menu item "PromptPro: Save Selection as Prompt" (Linux). The app writes the
// plugin into Terminator's config folder; terminator_harness.py loads it with Terminator's own plugin
// code, selects text in a real Terminator terminal and chooses the item. Opening the menu with the
// mouse is checked by hand.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { launch, resetData, startDriver, stopDriver } from './app.mjs'

before(startDriver)
after(stopDriver)

const BIN = resolve(process.env.PROMPTPRO_BIN ?? 'src-tauri/target/debug/prompt-pro')
const CONFIG = join(homedir(), '.config/terminator')
const PLUGIN = join(CONFIG, 'plugins/promptpro.py')
// promptpro-cli on the PATH, where the package installs it.
const env = { ...process.env, PATH: `${dirname(BIN)}:${process.env.PATH}` }
delete env.PROMPTPRO_DB_PATH

const savedCount = search => {
  const r = spawnSync('promptpro-cli', ['list', '--category', 'Saved', '--search', search, '--json'], { env, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return JSON.parse(r.stdout).count
}

test('W-149 Terminator: the app writes the plugin, and its right-click item saves a selection under Saved, never a secret', async () => {
  resetData()
  rmSync(CONFIG, { recursive: true, force: true })
  mkdirSync(CONFIG, { recursive: true })
  const app = await launch()
  try {
    for (let i = 0; i < 40 && !existsSync(PLUGIN); i++) await sleep(250)
    assert.ok(existsSync(PLUGIN), 'the app did not write the Terminator plugin')
  } finally {
    await app.quit()
  }

  writeFileSync(join(CONFIG, 'config'), '[global_config]\n  enabled_plugins = PromptProSaveSelection,\n')
  const stamp = Date.now()
  const text = `Summarize this log ${stamp}`
  const secret = `export OPENAI_API_KEY=sk-proj-AbC123dEf456GhI789jKl012MnO345pQr${stamp}`
  const r = spawnSync('python3', ['tests/e2e-app/terminator_harness.py', text, secret], { env, encoding: 'utf8', timeout: 60000 })
  assert.equal(r.status, 0, r.stderr)
  const out = JSON.parse(r.stdout.trim().split('\n').pop())

  assert.equal(out.available, true, 'Terminator does not list the plugin')
  assert.equal(out.enabled, 1, 'Terminator did not load the enabled plugin')
  assert.equal(out.saved.selected, true, 'the text was not selected in the terminal')
  assert.deepEqual(out.saved.items, ['PromptPro: Save Selection as Prompt'])
  assert.equal(out.saved.message, 'Saved selection to PromptPro.')
  assert.equal(savedCount(text), 1, 'the selection is not in the library under Saved')

  assert.match(out.secret.message, /^Selection not saved: it looks like it contains a secret/)
  assert.equal(savedCount(String(stamp)), 1, 'the secret was saved')

  assert.deepEqual(out.none.items, [], 'the item shows with nothing selected')
})
