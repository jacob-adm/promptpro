// The browser extension with the PromptPro installed on this Windows machine, in the Google Chrome, Microsoft Edge
// and Firefox people use: the same workflows as on Linux and macOS (tests/e2e-app/extensionFlows.mjs). The browsers find the
// helper as they do for a person, through the registry entries PromptPro wrote when it started.
// Run by .github/workflows/windows-trial.yml after tests/windows/trial.ps1, on a throwaway machine: it saves into the
// installed app's own library.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openExtension, sleep, withPage } from '../e2e-app/chromium.mjs'
import { blockedSite, clipStream, commandBar, copyAndInsertFromCard, ownBlockedSites, panelFollowsSaves, pickerAlwaysStrip, pickerBlanks, pickerByKeyboard, pickerHiddenChars, withoutTheApp } from '../e2e-app/extensionFlows.mjs'
import { insertAndSaveInFirefox, startFirefox, stopFirefox } from '../e2e-app/firefox.mjs'
import { parts } from '../devtools/parts.mjs'

const { LOCALAPPDATA, ProgramFiles } = process.env
const PROGRAMS = [ProgramFiles, process.env['ProgramFiles(x86)']]
const APP = [join(LOCALAPPDATA ?? '', 'PromptPro', 'PromptPro.exe'), join(ProgramFiles ?? '', 'PromptPro', 'PromptPro.exe')].find(existsSync)
const find = path => PROGRAMS.map(p => join(p ?? '', path)).find(existsSync)
const BROWSERS = {
  chrome: { exe: find('Google/Chrome/Application/chrome.exe'), key: 'HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.promptpro.host' },
  edge: { exe: find('Microsoft/Edge/Application/msedge.exe'), key: 'HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\com.promptpro.host' },
}
let app

/** The file that names the helper a browser starts, by the registry entry PromptPro wrote for it. */
function manifestOf(browser) {
  const r = spawnSync('reg', ['query', BROWSERS[browser].key, '/ve'], { encoding: 'utf8' })
  const manifest = r.stdout?.match(/REG_SZ\s+(.+?)\r?\n/)?.[1]
  assert.ok(manifest, `PromptPro did not register its helper for ${browser}: ${r.stdout}${r.stderr}`)
  return manifest
}

before(async () => {
  if (!process.env.GITHUB_ACTIONS) throw new Error('This is only for a throwaway GitHub machine.')
  assert.ok(APP, 'PromptPro is not installed')
  // When it runs already, this second start hands over to it and ends.
  app = spawn(APP, [], { stdio: 'ignore' })
  await sleep(5000)
})

after(() => { if (app?.exitCode === null) app.kill() })

/** Sends one native-messaging request to the installed helper, framed as a browser does. */
function askHelper(request) {
  const body = Buffer.from(JSON.stringify(request))
  const head = Buffer.alloc(4)
  head.writeUInt32LE(body.length)
  const out = spawnSync(JSON.parse(readFileSync(manifestOf('chrome'), 'utf8')).path, { input: Buffer.concat([head, body]), timeout: 15000 })
  assert.equal(out.status, 0, `helper failed: ${out.error ?? out.stderr}`)
  return JSON.parse(out.stdout.subarray(4, 4 + out.stdout.readUInt32LE(0)).toString())
}

/** Saves `texts` into the library through the helper and returns their ids, as the extension lists them. */
async function seed(browser, ...texts) {
  for (const text of texts) assert.equal(askHelper({ type: 'save_prompt', text, category: 'Seeded' }).status, 'ok')
  const reply = await browser.send({ action: 'LIST_PROMPTS' })
  assert.equal(reply.isNative, true, 'the extension fell back to its own storage')
  return texts.map(text => {
    const p = reply.prompts.find(q => q.text === text)
    assert.ok(p, `${text} is not listed`)
    return p.id
  })
}

/** What the browser says when the extension cannot reach the helper, and what the helper answers without a browser. */
async function whyNoHelper(browser, name) {
  const worker = await browser.worker()
  const said = await worker.value(`new Promise(r => chrome.runtime.sendNativeMessage('com.promptpro.host', { type: 'ping' }, a => r(chrome.runtime.lastError?.message ?? JSON.stringify(a))))`)
  worker.close()
  const manifest = manifestOf(name)
  let direct
  try { direct = JSON.stringify(askHelper({ type: 'ping' })) } catch (e) { direct = e.message }
  return `the extension cannot reach the helper. ${name} says: ${said}. Asked directly: ${direct}. ${manifest}: ${readFileSync(manifest, 'utf8')}`
}

/** Keeps the short messages the side panel shows, which are gone before a failed test can read them. */
const NOTE_MESSAGES = `(() => {
  window.messagesSeen = []
  new MutationObserver(all => all.forEach(m => m.addedNodes.forEach(n => n.className?.includes?.('toast') && messagesSeen.push(n.textContent))))
    .observe(document.body, { childList: true, subtree: true })
})()`

/** The side panel's messages so far, and the browser's windows and tabs. */
async function seen(browser) {
  const messages = await browser.ui.value('JSON.stringify(window.messagesSeen)')
  const tabs = await browser.ui.value(`chrome.windows.getAll({ populate: true }).then(all => JSON.stringify(all.map(w => [w.type, w.state, w.focused, w.tabs.map(t => [t.active, t.url])])))`)
  return `messages ${messages}; windows ${tabs}`
}

/** Runs `fn` with the extension on a new browser profile, beside the running app. */
async function withExtension(fn, name = 'chrome') {
  const { exe } = BROWSERS[name]
  assert.ok(exe, `${name} is not installed`)
  const profile = mkdtempSync(join(tmpdir(), 'ppc-'))
  const browser = await openExtension(profile, { browser: exe, pipe: true, args: [] })
  try {
    const status = await browser.send({ action: 'CHECK_STATUS' })
    if (!status.nativeConnected) assert.fail(await whyNoHelper(browser, name))
    await fn(browser)
  } finally {
    await browser.close()
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5 }) } catch { /* never hide the test's own error */ }
  }
}

async function saveSelection(browser) {
  const text = `Selected on Windows: café → ${Date.now()}`
  const worker = await browser.worker()
  try {
    // What the browser passes when "PromptPro: Save Selection as Prompt" is chosen.
    await worker.value(`onContextMenuClicked({ menuItemId: 'promptpro_save_selection', selectionText: ${JSON.stringify(text)} }, { url: 'https://example.com/article' })`)
  } finally {
    worker.close()
  }
  const saved = askHelper({ type: 'list_prompts' }).data.find(p => p.text === text)
  assert.ok(saved, 'the selection did not reach the app\'s library')
  assert.equal(saved.category, 'Saved')
}

for (const [name, title] of [['chrome', 'Google Chrome'], ['edge', 'Microsoft Edge']]) {
  test(`${title}: the extension reaches the app and lists its prompts`, () => withExtension(async browser => {
    await seed(browser, `Listed in ${title} ${Date.now()}`)
    assert.equal(await browser.ui.value(`document.querySelector('#btn-new-prompt').title`), 'New Prompt (Ctrl+N)')
  }, name))
  test(`${title}: copy and insert a prompt from its side panel card, filling its variables first`, () =>
    withPage(url => withExtension(browser => copyAndInsertFromCard(browser, url, seed), name)))
  test(`${title}: Save Selection puts the exact text into the app's library`, () => withExtension(saveSelection, name))
}

test('search the in-page picker and choose a prompt with the keyboard', () => withPage(url => withExtension(async browser => {
  await pickerByKeyboard(browser, url, seed)
  await pickerBlanks(browser, url, seed)
})))
test('run a prompt from the side panel command bar', () => withPage(url => withExtension(browser => commandBar(browser, url, seed))))
test('the side panel clip stream, from empty through grab (never a secret) to purge', () => withPage(url => withExtension(browser => clipStream(browser, url))))
test('the open side panel shows prompts saved by Save Selection or the app', () => withPage(url => withExtension(browser => panelFollowsSaves(browser, url, seed))))
test('Save Selection on a password manager, bank or sign-in site saves nothing and says why', () => withPage(url => withExtension(browser => blockedSite(browser, url))))
test('your own blocked sites are followed by Save Selection', () => withPage(url => withExtension(browser => ownBlockedSites(browser, url))))
test('a prompt with hidden characters asks before the picker inserts it, and Always strip is kept per site', () => withPage(url => withExtension(async browser => {
  await pickerHiddenChars(browser, url, seed)
  await pickerAlwaysStrip(browser, url, seed)
})))

for (const [name, title] of [['chrome', 'Google Chrome'], ['edge', 'Microsoft Edge']]) {
  test(`${title}: without the desktop app the extension works from its own storage`, async () => {
    const { exe, key } = BROWSERS[name]
    const manifest = manifestOf(name)
    const profile = mkdtempSync(join(tmpdir(), 'ppn-'))
    // As on a computer where PromptPro was never installed: the browser finds no helper.
    assert.equal(spawnSync('reg', ['delete', key, '/f']).status, 0)
    try {
      let browser
      const open = async () => {
        browser = await openExtension(profile, { browser: exe, pipe: true, args: [] })
        await browser.ui.value(NOTE_MESSAGES)
        const close = browser.close
        browser.close = async () => {
          console.log(`${name} without the app: ${await seen(browser).catch(e => e.message)}`)
          await close()
        }
        return browser
      }
      await withPage(url => withoutTheApp(open, url))
    } finally {
      spawnSync('reg', ['add', key, '/ve', '/t', 'REG_SZ', '/d', manifest, '/f'])
      try { rmSync(profile, { recursive: true, force: true, maxRetries: 5 }) } catch { /* never hide the test's own error */ }
    }
  })
}

test('Google Chrome: the PromptPro tab in the developer tools names the causes and keeps secrets out', async () => {
  const all = await parts('chrome', { E2E_CHROME: BROWSERS.chrome.exe }, 5)
  assert.equal(all.length, 13)
  for (const { code, out } of all) assert.equal(code, 0, out)
})

// The machine has Firefox and geckodriver installed; Firefox finds the helper through its own registry entry.
const FIREFOX = find('Mozilla Firefox/firefox.exe')
const GECKODRIVER = join(process.env.GECKOWEBDRIVER ?? '', 'geckodriver.exe')

test('Firefox: the extension reaches the app, inserts its prompt with the picker and saves a selection into it', async () => {
  assert.ok(FIREFOX && existsSync(GECKODRIVER), `Firefox: ${FIREFOX}, geckodriver: ${GECKODRIVER}`)
  try {
    await startFirefox({ firefox: FIREFOX, geckodriver: GECKODRIVER })
    await insertAndSaveInFirefox(askHelper)
  } finally {
    await stopFirefox()
  }
})

test('Firefox: the PromptPro tab in the developer tools names the causes and keeps secrets out', async () => {
  const all = await parts('firefox', { E2E_FIREFOX: FIREFOX, E2E_GECKODRIVER: GECKODRIVER }, 4)
  assert.equal(all.length, 13)
  for (const { code, out } of all) assert.equal(code, 0, out)
})
