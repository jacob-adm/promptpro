// The PromptPro extension in Firefox, beside the running app: the first browser outside Chromium that
// runs the extension. Run by ci/macos/run.sh, which fetches pinned Firefox and geckodriver builds
// (E2E_FIREFOX, E2E_GECKODRIVER). The extension is installed as a temporary add-on.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { ended, ID, insertAndSaveInFirefox, startFirefox, stopFirefox } from '../e2e-app/firefox.mjs'

const APP = process.env.PROMPTPRO_APP
const FIREFOX = process.env.E2E_FIREFOX
const GECKODRIVER = process.env.E2E_GECKODRIVER
const HOME = mkdtempSync('/tmp/ppf-') // short: the app's single-instance socket lives under HOME
const env = { ...process.env, HOME }
const MOZILLA = join(HOME, 'Library/Application Support/Mozilla')
const sleep = ms => new Promise(r => setTimeout(r, ms))
let app

/** On macOS Firefox reads helper manifests from the real home folder's Mozilla folder, whatever HOME says; points that
 * one lookup at this run's home, where the app registered its helper. */
async function prepare(wd) {
  await wd('POST', '/moz/context', { context: 'chrome' })
  await wd('POST', '/execute/sync', { script: `
    const dir = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile); dir.initWithPath(arguments[0])
    try { Services.dirsvc.undefine("XREUserNativeManifests") } catch (e) {}
    Services.dirsvc.set("XREUserNativeManifests", dir)`, args: [MOZILLA] })
  await wd('POST', '/moz/context', { context: 'content' })
}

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

  await startFirefox({ firefox: join(FIREFOX, 'Contents/MacOS/firefox'), geckodriver: GECKODRIVER, env, prepare })
})

after(async () => {
  await stopFirefox()
  await ended(app)
  rmSync(HOME, { recursive: true, force: true, maxRetries: 5 })
})

test('W-122 on macOS in Firefox: the extension reaches the app, inserts its prompt with the picker and saves a selection into it', () => insertAndSaveInFirefox(askHelper))
