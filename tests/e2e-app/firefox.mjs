// Drives the PromptPro extension in Firefox through geckodriver, for the macOS checks (tests/macos) and the Windows
// trial (tests/windows). The extension is installed as a temporary add-on.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { createServer } from 'node:http'

const PORT = 4457
export const ID = JSON.parse(readFileSync('chrome-extension/manifest.json', 'utf8')).browser_specific_settings.gecko.id
// Firefox gives each add-on a random internal address; a fixed one lets the test open the sidebar page.
const UUID = '5c9b7a1e-3d2f-4e6a-9b1c-0d8e7f6a5b4c'
const SIDEBAR = `moz-extension://${UUID}/sidepanel/sidepanel.html`
const ENTER = ''
const sleep = ms => new Promise(r => setTimeout(r, ms))
let driver, server, session, sidebar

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

/** Starts `firefox` with the extension and opens its sidebar page. `prepare` runs before the extension is installed. */
export async function startFirefox({ firefox, geckodriver, env = process.env, prepare = async () => {} }) {
  server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end('<!doctype html><title>PromptPro check</title><textarea id="box" autofocus></textarea>')
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  driver = spawn(geckodriver, ['--port', String(PORT), '--allow-system-access'], { env, stdio: 'ignore' })
  for (let i = 0; i < 40 && !session; i++) {
    try {
      const reply = await (await fetch(`http://127.0.0.1:${PORT}/session`, { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ capabilities: { alwaysMatch: { 'moz:firefoxOptions': { binary: firefox,
          prefs: { 'extensions.webextensions.uuids': JSON.stringify({ [ID]: UUID }) } } } } }) })).json()
      session = reply.value?.sessionId
    } catch { await sleep(500) }
  }
  assert.ok(session, 'geckodriver did not start Firefox')
  await prepare(wd)
  assert.equal(await wd('POST', '/moz/addon/install', { path: resolve('chrome-extension'), temporary: true }), ID)
  await wd('POST', '/url', { url: SIDEBAR })
  sidebar = await wd('GET', '/window')
}

export async function stopFirefox() {
  if (session) await fetch(`http://127.0.0.1:${PORT}/session/${session}`, { method: 'DELETE' }).catch(() => {})
  await ended(driver)
  server?.close()
}

/** Ends a program this test started and waits until it is gone. */
export async function ended(p) {
  if (!p || p.exitCode !== null || p.signalCode !== null) return
  const exited = new Promise(r => p.once('exit', r))
  p.kill()
  const late = setTimeout(() => p.kill('SIGKILL'), 5000)
  await exited
  clearTimeout(late)
}

/** W-122: the extension reaches the app, inserts its prompt with the picker and saves a selection into it. */
export async function insertAndSaveInFirefox(askHelper) {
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
}
