// The extension's side panel and in-page picker on macOS: the same workflows as on Linux
// (tests/e2e-app/extensionFlows.mjs), with the Mac clipboard and Playwright's Chromium.
// Run by ci/macos/run.sh, which builds PromptPro.app and fetches Chromium.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { openExtension, readClipboard, sleep, withPage, writeClipboard } from '../e2e-app/chromium.mjs'
import { blockedSite, clipStream, ownBlockedSites, panelFollowsSaves, commandBar, copyAndInsertFromCard, pickerBlanks, pickerByKeyboard, withoutTheApp } from '../e2e-app/extensionFlows.mjs'

const APP = process.env.PROMPTPRO_APP
const HOST = join(APP ?? '', 'Contents/MacOS/promptpro-host')
// A short path: the app's single-instance socket lives under HOME, and macOS caps socket paths at 104 bytes.
const HOME = mkdtempSync('/tmp/pps-')
const SUPPORT = join(HOME, 'Library/Application Support')
const env = { ...process.env, HOME }
const REGISTERED = join(SUPPORT, 'Chromium/NativeMessagingHosts')
// The Google Chrome people install. It ignores --load-extension, so it is driven over the DevTools pipe.
const CHROME = process.env.E2E_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const CHROME_REGISTERED = join(SUPPORT, 'Google/Chrome/NativeMessagingHosts')
// The checks use the real clipboard; what the person had on it is put back afterwards.
const theirClipboard = readClipboard()
let app

before(async () => {
  assert.ok(APP, 'set PROMPTPRO_APP to the built PromptPro.app')
  // Installed, so the app registers its helper for them.
  for (const b of ['Chromium', 'Google/Chrome']) mkdirSync(join(SUPPORT, b), { recursive: true })
  app = spawn(join(APP, 'Contents/MacOS/PromptPro'), [], { env, stdio: 'ignore' })
  for (const dir of [REGISTERED, CHROME_REGISTERED]) {
    const manifest = join(dir, 'com.promptpro.host.json')
    let found = false
    for (let i = 0; i < 120 && !found; i++) {
      try { readFileSync(manifest); found = true } catch { await sleep(250) }
    }
    assert.ok(found, `the app did not register its helper at ${manifest}`)
  }
})

after(async () => {
  if (app && app.exitCode === null) {
    const exited = new Promise(r => app.once('exit', r))
    app.kill()
    await exited
  }
  writeClipboard(theirClipboard)
  rmSync(HOME, { recursive: true, force: true, maxRetries: 5 })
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

/**
 * Runs `fn` with the extension on a new browser profile (so each check starts with an empty clip stream),
 * beside the running app. Chromium reads helpers from its profile folder, so the profile gets the helper
 * the app registered (W-91 checks that registration).
 */
async function withExtension(fn, { chrome = false } = {}) {
  const profile = mkdtempSync('/tmp/ppc-')
  cpSync(chrome ? CHROME_REGISTERED : REGISTERED, join(profile, 'NativeMessagingHosts'), { recursive: true })
  const how = chrome ? { browser: CHROME, pipe: true } : { port: 9335 }
  const browser = await openExtension(profile, { ...how, args: ['--use-mock-keychain'], env })
  try {
    const status = await browser.send({ action: 'CHECK_STATUS' })
    assert.equal(status.nativeConnected, true, 'the extension cannot reach the helper')
    await fn(browser)
  } finally {
    await browser.close()
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5 }) } catch { /* never hide the test's own error */ }
  }
}

test('W-103 on macOS: copy and insert a prompt from its side panel card, filling its variables first', async () => {
  await withPage(url => withExtension(browser => copyAndInsertFromCard(browser, url, seed)))
})

test('W-104 on macOS: the side panel clip stream, from empty through grab (never a secret) to purge', async () => {
  await withPage(url => withExtension(browser => clipStream(browser, url)))
})

test('W-105 on macOS: run a prompt from the side panel command bar, and switch views and sound', async () => {
  await withPage(url => withExtension(browser => commandBar(browser, url, seed)))
})

test('W-106 on macOS: search the in-page picker and choose a prompt with the keyboard', async () => {
  await withPage(url => withExtension(async browser => {
    await pickerByKeyboard(browser, url, seed)
    await pickerBlanks(browser, url, seed)
  }))
})

test('W-109 on macOS: Save Selection on a password manager, bank or sign-in site saves nothing and says why', async () => {
  await withPage(url => withExtension(browser => blockedSite(browser, url)))
})

test('W-110 on macOS: add and remove your own blocked sites in the side panel, and Save Selection follows the list', async () => {
  await withPage(url => withExtension(browser => ownBlockedSites(browser, url)))
})

test('W-117 on macOS in Google Chrome: the extension reaches the app, inserts its prompts and saves a selection into it',
  { skip: existsSync(CHROME) ? false : `Google Chrome is not installed at ${CHROME}` }, async () => {
    const chrome = { chrome: true }
    await withPage(url => withExtension(browser => pickerByKeyboard(browser, url, seed), chrome))
    await withPage(url => withExtension(browser => copyAndInsertFromCard(browser, url, seed), chrome))
    await withExtension(async browser => {
      const text = `Selected in Chrome ${Date.now()}`
      const worker = await browser.worker()
      try {
        // What Chrome passes when "PromptPro: Save Selection as Prompt" is chosen.
        await worker.value(`onContextMenuClicked({ menuItemId: 'promptpro_save_selection', selectionText: ${JSON.stringify(text)} }, { url: 'https://example.com/article' })`)
      } finally {
        worker.close()
      }
      const saved = askHelper({ type: 'list_prompts' }).data.find(p => p.text === text)
      assert.ok(saved, 'the selection did not reach the app\'s library')
      assert.equal(saved.category, 'Saved')
    }, chrome)
  })

test('W-120 on macOS: the open side panel shows prompts saved by Save Selection or the app, without refresh', async () => {
  await withPage(url => withExtension(browser => panelFollowsSaves(browser, url, seed)))
})

test('W-108 on macOS: the extension without the desktop app keeps working from its own storage', async () => {
  // Another home folder, where no app has registered a helper.
  const home = mkdtempSync('/tmp/ppn-')
  const profile = mkdtempSync('/tmp/ppc-')
  try {
    const open = () => openExtension(profile, { port: 9335, args: ['--use-mock-keychain'], env: { ...process.env, HOME: home } })
    await withPage(url => withoutTheApp(open, url))
  } finally {
    for (const dir of [profile, home]) {
      try { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) } catch { /* never hide the test's own error */ }
    }
  }
})
