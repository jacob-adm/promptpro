// The browser extension and the macOS app share one library, with no setup step.
// Run by ci/macos/run.sh, which builds PromptPro.app and fetches Playwright's Chromium.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'

const APP = process.env.PROMPTPRO_APP
const HOST = join(APP ?? '', 'Contents/MacOS/promptpro-host')
const EXTENSION_ID = readFileSync('src-tauri/src/native_host.rs', 'utf8').match(/EXTENSION_ID: &str = "([a-p]{32})"/)[1]
// A short path: the app's single-instance socket lives under HOME, and macOS caps socket paths at 104 bytes.
const HOME = mkdtempSync('/tmp/ppm-')
const SUPPORT = join(HOME, 'Library/Application Support')
const BROWSERS = ['Google/Chrome', 'Chromium', 'BraveSoftware/Brave-Browser', 'Microsoft Edge']
const DB = join(SUPPORT, 'com.promptpro.dev/promptpro.db')
const env = { ...process.env, HOME }
const sleep = ms => new Promise(r => setTimeout(r, ms))
let app

before(async () => {
  assert.ok(APP, 'set PROMPTPRO_APP to the built PromptPro.app')
  for (const b of BROWSERS) mkdirSync(join(SUPPORT, b), { recursive: true }) // installed, so the app registers for it
  app = spawn(join(APP, 'Contents/MacOS/PromptPro'), [], { env, stdio: 'ignore' })
})

after(async () => {
  if (app && app.exitCode === null) {
    const exited = new Promise(r => app.once('exit', r))
    app.kill()
    await exited
  }
  rmSync(HOME, { recursive: true, force: true, maxRetries: 5 })
})

/** Reads a file the app writes on start, waiting for it to appear. */
async function waitForFile(file) {
  for (let i = 0; i < 120; i++) {
    try { return readFileSync(file, 'utf8') } catch { await sleep(250) }
  }
  assert.fail(`the app did not write ${file}`)
}

test('W-91 on macOS: starting the app registers its helper with Chrome, Chromium, Brave and Edge', async () => {
  for (const b of BROWSERS) {
    const m = JSON.parse(await waitForFile(join(SUPPORT, b, 'NativeMessagingHosts/com.promptpro.host.json')))
    assert.equal(m.name, 'com.promptpro.host', b)
    assert.equal(realpathSync(m.path), realpathSync(HOST), `${b} manifest must point at the helper inside the app bundle`)
    assert.deepEqual(m.allowed_origins, [`chrome-extension://${EXTENSION_ID}/`], b)
  }
})

/** Sends one native-messaging request to the bundled helper, framed as a browser does. */
function askHelper(request) {
  const body = Buffer.from(JSON.stringify(request))
  const head = Buffer.alloc(4)
  head.writeUInt32LE(body.length)
  const out = spawnSync(HOST, { env, input: Buffer.concat([head, body]), timeout: 15000 })
  assert.equal(out.status, 0, `helper failed: ${out.stderr}`)
  return JSON.parse(out.stdout.subarray(4, 4 + out.stdout.readUInt32LE(0)).toString())
}

/**
 * Starts Chromium with the unpacked extension on the Chromium profile folder in HOME, where the app
 * registered its helper, and opens the extension's side panel page as a tab driven over CDP.
 */
async function openExtension() {
  const port = 9334
  const ext = resolve('chrome-extension')
  const proc = spawn(process.env.E2E_CHROMIUM, ['--no-first-run', '--use-mock-keychain', `--user-data-dir=${join(SUPPORT, 'Chromium')}`,
    `--load-extension=${ext}`, `--disable-extensions-except=${ext}`, `--remote-debugging-port=${port}`, 'about:blank'], { env, stdio: 'ignore' })
  const page = `chrome-extension://${EXTENSION_ID}/sidepanel/sidepanel.html`
  let target
  for (let i = 0; i < 60 && !target; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      if (list.some(t => t.url.startsWith(`chrome-extension://${EXTENSION_ID}/`))) {
        target = await (await fetch(`http://127.0.0.1:${port}/json/new?${page}`, { method: 'PUT' })).json()
      }
    } catch { /* not up yet */ }
    if (!target) await sleep(500)
  }
  const close = async () => {
    const exited = new Promise(r => proc.once('exit', r))
    proc.kill()
    await exited
  }
  if (!target) { await close(); assert.fail('Chromium did not load the PromptPro extension') }
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail })
  let id = 0
  const replies = new Map()
  ws.onmessage = e => { const m = JSON.parse(e.data); replies.get(m.id)?.(m); replies.delete(m.id) }
  const evaluate = expression => new Promise(r => {
    replies.set(++id, r)
    ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }))
  })
  let ready = false // the tab starts on about:blank
  for (let i = 0; i < 40 && !ready; i++) {
    ready = (await evaluate(`location.href.startsWith('chrome-extension://') && !!globalThis.chrome?.runtime?.sendMessage`)).result?.result?.value === true
    if (!ready) await sleep(250)
  }
  /** Sends one message to the extension's background worker, as its side panel does. */
  const send = async message => {
    const reply = await evaluate(`new Promise(r => chrome.runtime.sendMessage(${JSON.stringify(message)}, r))`)
    assert.ok(reply.result && !reply.result.exceptionDetails, JSON.stringify(reply))
    return reply.result.result.value
  }
  return { ready, send, close: async () => { ws.close(); await close() } }
}

test('W-90 on macOS: the extension lists the app library and saves into it', async () => {
  await waitForFile(DB) // the app created its library
  const fromApp = `In the app library ${Date.now()}`
  const fromExtension = `Saved in the extension ${Date.now()}`
  assert.equal(askHelper({ type: 'save_prompt', text: fromApp, category: 'Desk' }).status, 'ok')

  const browser = await openExtension()
  try {
    assert.ok(browser.ready, 'the extension side panel page did not load')
    const listed = await browser.send({ action: 'LIST_PROMPTS' })
    assert.equal(listed.isNative, true, 'the extension fell back to its own storage')
    assert.ok(listed.prompts.some(p => p.text === fromApp), JSON.stringify(listed.prompts.map(p => p.text)))
    const saved = await browser.send({ action: 'SAVE_PROMPT', prompt: { text: fromExtension, category: 'Browser' } })
    assert.equal(saved.success, true, JSON.stringify(saved))
  } finally {
    await browser.close()
  }
  // Read the app's own database file directly, not through the helper.
  const rows = spawnSync('sqlite3', [DB, 'SELECT text FROM prompts'], { encoding: 'utf8' })
  assert.equal(rows.status, 0, rows.stderr)
  assert.ok(rows.stdout.split('\n').includes(fromExtension), rows.stdout)
})
