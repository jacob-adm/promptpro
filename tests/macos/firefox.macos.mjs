// The PromptPro extension in Firefox, beside the running app: the first browser outside Chromium that
// runs the extension. Run by ci/macos/run.sh, which fetches pinned Firefox and geckodriver builds
// (E2E_FIREFOX, E2E_GECKODRIVER). The extension is installed as a temporary add-on.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { createServer } from 'node:http'

const APP = process.env.PROMPTPRO_APP
const FIREFOX = process.env.E2E_FIREFOX
const GECKODRIVER = process.env.E2E_GECKODRIVER
const HOME = mkdtempSync('/tmp/ppf-') // short: the app's single-instance socket lives under HOME
const env = { ...process.env, HOME }
const PORT = 4457
const ID = JSON.parse(readFileSync('chrome-extension/manifest.json', 'utf8')).browser_specific_settings.gecko.id
// Firefox gives each add-on a random internal address; a fixed one lets the test open the sidebar page.
const UUID = '5c9b7a1e-3d2f-4e6a-9b1c-0d8e7f6a5b4c'
const SIDEBAR = `moz-extension://${UUID}/sidepanel/sidepanel.html`
const MOZILLA = join(HOME, 'Library/Application Support/Mozilla')
const ENTER = ''
const sleep = ms => new Promise(r => setTimeout(r, ms))
let app, driver, server, session, sidebar

async function wd(method, path, body) {
  const reply = await (await fetch(`http://127.0.0.1:${PORT}/session/${session}${path}`, {
    method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body),
  })).json()
  assert.ok(!reply.value?.error, `WebDriver ${method} ${path}: ${JSON.stringify(reply.value)}`)
  return reply.value
}
/** Runs `body` in the current page and returns what it passes to `done`. */
const run = (body, ...args) => wd('POST', '/execute/async', { script: `const done = arguments[arguments.length - 1]; ${body}`, args })
/** Sends one message to the extension's background, as its sidebar does. */
const send = message => run('chrome.runtime.sendMessage(arguments[0], done)', message)
const element = async css => Object.values(await wd('POST', '/element', { using: 'css selector', value: css }))[0]

function askHelper(request) {
  const body = Buffer.from(JSON.stringify(request))
  const head = Buffer.alloc(4)
  head.writeUInt32LE(body.length)
  const out = spawnSync(join(APP, 'Contents/MacOS/promptpro-host'), { env, input: Buffer.concat([head, body]), timeout: 15000 })
  assert.equal(out.status, 0, `helper failed: ${out.stderr}`)
  return JSON.parse(out.stdout.subarray(4, 4 + out.stdout.readUInt32LE(0)).toString())
}

before(async () => {
  assert.ok(APP && FIREFOX && GECKODRIVER, 'set PROMPTPRO_APP, E2E_FIREFOX and E2E_GECKODRIVER (ci/macos/run.sh does)')
  mkdirSync(join(HOME, 'Library/Application Support/Firefox'), { recursive: true }) // installed, so the app registers for it
  app = spawn(join(APP, 'Contents/MacOS/PromptPro'), [], { env, stdio: 'ignore' })
  const manifest = join(MOZILLA, 'NativeMessagingHosts/com.promptpro.host.json')
  let registered = null
  for (let i = 0; i < 120 && !registered; i++) {
    try { registered = JSON.parse(readFileSync(manifest, 'utf8')) } catch { await sleep(250) }
  }
  assert.deepEqual(registered?.allowed_extensions, [ID], `the app did not register its helper for Firefox at ${manifest}`)

  server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end('<!doctype html><title>PromptPro check</title><textarea id="box" autofocus></textarea>')
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  driver = spawn(GECKODRIVER, ['--port', String(PORT), '--allow-system-access'], { env, stdio: 'ignore' })
  for (let i = 0; i < 40 && !session; i++) {
    try {
      const reply = await (await fetch(`http://127.0.0.1:${PORT}/session`, { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ capabilities: { alwaysMatch: { 'moz:firefoxOptions': { binary: join(FIREFOX, 'Contents/MacOS/firefox'),
          prefs: { 'extensions.webextensions.uuids': JSON.stringify({ [ID]: UUID }) } } } } }) })).json()
      session = reply.value?.sessionId
    } catch { await sleep(500) }
  }
  assert.ok(session, 'geckodriver did not start Firefox')
  // On macOS Firefox reads helper manifests from the real home folder's Mozilla folder, whatever HOME
  // says; point that one lookup at this run's home, where the app registered its helper.
  await wd('POST', '/moz/context', { context: 'chrome' })
  await wd('POST', '/execute/sync', { script: `
    const dir = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile); dir.initWithPath(arguments[0])
    try { Services.dirsvc.undefine("XREUserNativeManifests") } catch (e) {}
    Services.dirsvc.set("XREUserNativeManifests", dir)`, args: [MOZILLA] })
  await wd('POST', '/moz/context', { context: 'content' })
  assert.equal(await wd('POST', '/moz/addon/install', { path: resolve('chrome-extension'), temporary: true }), ID)
  await wd('POST', '/url', { url: SIDEBAR })
  sidebar = await wd('GET', '/window')
})

after(async () => {
  if (session) await fetch(`http://127.0.0.1:${PORT}/session/${session}`, { method: 'DELETE' }).catch(() => {})
  for (const p of [driver, app]) {
    if (p && p.exitCode === null && p.signalCode === null) {
      const exited = new Promise(r => p.once('exit', r))
      p.kill()
      const late = setTimeout(() => p.kill('SIGKILL'), 5000)
      await exited
      clearTimeout(late)
    }
  }
  server?.close()
  rmSync(HOME, { recursive: true, force: true, maxRetries: 5 })
})

test('W-122 on macOS in Firefox: the extension reaches the app, inserts its prompt with the picker and saves a selection into it', async () => {
  const stamp = Date.now()
  const text = `Firefox check ${stamp}`
  assert.equal(askHelper({ type: 'save_prompt', text, category: 'Checks' }).status, 'ok')

  // The sidebar page lists the app's library through the helper.
  assert.equal((await send({ action: 'CHECK_STATUS' })).nativeConnected, true, 'the extension cannot reach the helper')
  const listed = await send({ action: 'LIST_PROMPTS' })
  assert.equal(listed.isNative, true, 'the extension fell back to its own storage')
  assert.ok(listed.prompts.some(p => p.text === text), 'the app\'s prompt is not listed')

  // The in-page picker on a web page inserts it into the text box last clicked.
  const page = (await wd('POST', '/window/new', { type: 'tab' })).handle
  await wd('POST', '/window', { handle: page })
  const url = `http://127.0.0.1:${server.address().port}/`
  await wd('POST', '/url', { url })
  await wd('POST', `/element/${await element('#box')}/click`, {})
  await wd('POST', '/window', { handle: sidebar })
  const toggled = await run(`chrome.tabs.query({}).then(ts => { const t = ts.find(x => (x.url || '').startsWith(arguments[0])); return t ? browser.runtime.getBackgroundPage().then(bg => bg.onContextMenuClicked({ menuItemId: 'promptpro_open_picker' }, t)).then(() => 'sent to ' + t.id, e => 'send failed: ' + e) : 'no tab: ' + JSON.stringify(ts.map(x => x.url)) }).then(done, e => done(String(e)))`, url)
  assert.match(toggled, /^sent to /, `the picker was not asked to open: ${toggled}`)
  await wd('POST', '/window', { handle: page })
  let frame = null
  for (let i = 0; i < 40 && !frame; i++) {
    frame = await wd('POST', '/elements', { using: 'css selector', value: 'iframe[title="PromptPro"]' }).then(f => f[0]); if (!frame) await sleep(250)
  }
  assert.ok(frame, 'the picker did not open on the page')
  await wd('POST', '/frame', { id: frame })
  for (let i = 0; i < 40 && !(await wd('POST', '/execute/sync', { script: 'return document.querySelectorAll(".promptpro-item").length > 0', args: [] })); i++) await sleep(250)
  await wd('POST', `/element/${await element('.promptpro-search-input')}/value`, { text: String(stamp) })
  for (let i = 0; i < 20 && (await wd('POST', '/execute/sync', { script: 'return document.querySelectorAll(".promptpro-item").length', args: [] })) !== 1; i++) await sleep(250)
  await wd('POST', `/element/${await element('.promptpro-search-input')}/value`, { text: ENTER })
  await wd('POST', '/frame/parent', {})
  let box = ''
  for (let i = 0; i < 40 && box !== text; i++) {
    box = await wd('POST', '/execute/sync', { script: 'return document.querySelector("#box").value', args: [] })
    if (box !== text) await sleep(250)
  }
  assert.equal(box, text, 'the picker did not insert the prompt into the page')

  // Save Selection, as the right-click menu item does, reaches the app's library.
  const selected = `Selected in Firefox ${stamp}`
  await wd('POST', '/window', { handle: sidebar })
  await run(`browser.runtime.getBackgroundPage().then(bg => bg.onContextMenuClicked({ menuItemId: 'promptpro_save_selection', selectionText: arguments[0] }, { url: 'https://example.com/article' })).then(() => done(true), e => done(String(e)))`, selected)
  let saved
  for (let i = 0; i < 40 && !saved; i++) {
    saved = askHelper({ type: 'list_prompts' }).data.find(p => p.text === selected)
    if (!saved) await sleep(250)
  }
  assert.ok(saved, 'the selection did not reach the app\'s library')
  assert.equal(saved.category, 'Saved')
})
