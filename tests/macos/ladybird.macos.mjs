// PromptPro with the Ladybird browser, the first browser with its own engine that PromptPro is checked with.
// Ladybird has no extensions yet, so this is the desktop path: the Command Deck inserts into the page.
// Run by ci/macos/run.sh, which fetches the pinned Ladybird release (E2E_LADYBIRD) and drives it with the
// WebDriver it ships.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { answerFirstRun, bringToFront, focusedWindow, keysIn, raiseWindow, texts, waitForText } from './ax.mjs'
import { readClipboard, writeClipboard } from '../e2e-app/chromium.mjs'

const APP = process.env.PROMPTPRO_APP
const LADYBIRD = process.env.E2E_LADYBIRD
const HOME = mkdtempSync('/tmp/ppl-') // short: the app's single-instance socket lives under HOME
const env = { ...process.env, HOME }
const PORT = 9517
const DECK = 'PromptPro Command Deck'
const sleep = ms => new Promise(r => setTimeout(r, ms))
// The checks use the real clipboard; what the person had on it is put back afterwards.
const theirClipboard = readClipboard()
let app, driver, server, session

/** One WebDriver command to Ladybird's own WebDriver. */
async function wd(method, path, body) {
  const reply = await (await fetch(`http://127.0.0.1:${PORT}${path}`, {
    method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body),
  })).json()
  assert.ok(!reply.value?.error, `WebDriver ${method} ${path}: ${JSON.stringify(reply.value)}`)
  return reply.value
}
const boxValue = () => wd('POST', `/session/${session}/execute/sync`, { script: 'return document.querySelector("#box").value', args: [] })

function askHelper(request) {
  const body = Buffer.from(JSON.stringify(request))
  const head = Buffer.alloc(4)
  head.writeUInt32LE(body.length)
  const out = spawnSync(join(APP, 'Contents/MacOS/promptpro-host'), { env, input: Buffer.concat([head, body]), timeout: 15000 })
  assert.equal(out.status, 0, `helper failed: ${out.stderr}`)
  return JSON.parse(out.stdout.subarray(4, 4 + out.stdout.readUInt32LE(0)).toString())
}

before(async () => {
  assert.ok(APP, 'set PROMPTPRO_APP to the built PromptPro.app')
  assert.ok(LADYBIRD, 'set E2E_LADYBIRD to Ladybird.app (ci/macos/run.sh fetches it)')
  app = spawn(join(APP, 'Contents/MacOS/PromptPro'), [], { env, stdio: 'ignore' })
  await answerFirstRun(app.pid)
  await waitForText(app.pid, t => t.includes('Prompts'), 'the main window')
  server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end('<!doctype html><title>PromptPro check</title><textarea id="box" autofocus style="width:600px;height:200px"></textarea>')
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  driver = spawn(join(LADYBIRD, 'Contents/MacOS/WebDriver'), ['--port', String(PORT), '--profile-path', join(HOME, 'ladybird')], { stdio: 'ignore' })
  for (let i = 0; i < 40 && !session; i++) {
    try { session = (await wd('POST', '/session', { capabilities: {} })).sessionId } catch { await sleep(500) }
  }
  assert.ok(session, 'Ladybird WebDriver did not start a session')
})

after(async () => {
  if (session) await wd('DELETE', `/session/${session}`).catch(() => {})
  for (const p of [driver, app]) {
    if (p && p.exitCode === null && p.signalCode === null) {
      const exited = new Promise(r => p.once('exit', r))
      p.kill()
      // Ladybird's WebDriver can outlive SIGTERM while it shuts its browser down: give it 5 s, then end it.
      const late = setTimeout(() => p.kill('SIGKILL'), 5000)
      await exited
      clearTimeout(late)
    }
  }
  server?.close()
  writeClipboard(theirClipboard)
  rmSync(HOME, { recursive: true, force: true, maxRetries: 5 })
})

test('W-121 on macOS: insert a prompt from the Command Deck into a page in the Ladybird browser', async () => {
  const stamp = Date.now()
  const text = `Ladybird check ${stamp}\nSecond line: café 👩‍💻`
  assert.equal(askHelper({ type: 'save_prompt', text, category: 'Checks' }).status, 'ok')
  writeClipboard('')

  await wd('POST', `/session/${session}/url`, { url: `http://127.0.0.1:${server.address().port}/` })
  const box = Object.values(await wd('POST', `/session/${session}/element`, { using: 'css selector', value: '#box' }))[0]
  await wd('POST', `/session/${session}/element/${box}/click`, {})
  bringToFront('Ladybird')

  // The Deck's shortcut, from Ladybird, as a person presses it; then find the prompt and press Enter.
  keysIn('Ladybird', { text: ' ', modifiers: ['command', 'shift'] })
  for (let i = 0; i < 40 && focusedWindow(app.pid) !== DECK; i++) await sleep(100)
  await sleep(500)
  // When the main window is open too, the Deck can open behind it in key order: raise it as a person clicks it.
  if (focusedWindow(app.pid) !== DECK) raiseWindow(app.pid, DECK)
  assert.equal(focusedWindow(app.pid), DECK, 'the Command Deck did not open with keyboard focus')
  keysIn('PromptPro', { text: String(stamp) })
  await sleep(800)
  keysIn('PromptPro', { text: '\r' })

  // The Deck closes and pastes into Ladybird. The gate starts the app from a terminal that has Accessibility,
  // which macOS extends to it, so PromptPro may send the Cmd+V (W-52 checks a normal install by hand).
  for (let i = 0; i < 50 && (await boxValue()) !== text; i++) await sleep(100)
  if ((await boxValue()) !== text) {
    const alive = spawnSync('kill', ['-0', String(app.pid)]).status === 0
    assert.fail(`Ladybird's text box holds ${JSON.stringify(await boxValue())}; clipboard ${JSON.stringify(readClipboard())}; `
      + (alive ? `PromptPro shows ${JSON.stringify(texts(app.pid))}` : 'PromptPro is no longer running'))
  }
  assert.equal(readClipboard(), text, 'the prompt is also left on the clipboard')
})
