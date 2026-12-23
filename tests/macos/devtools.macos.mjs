// The PromptPro tab in the developer tools of Firefox and of the installed Google Chrome, without a
// window. Run by ci/macos/run.sh, which names the pinned Firefox and geckodriver builds.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { parts } from '../devtools/parts.mjs'

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

const chrome = existsSync(CHROME)
// Both browsers run side by side, each on its own ports.
const firefoxParts = parts('firefox', { E2E_FIREFOX: join(process.env.E2E_FIREFOX, 'Contents/MacOS/firefox') }, 4)
const chromeParts = chrome ? parts('chrome', { E2E_CHROME: CHROME }, 5) : []

async function passes(started) {
  const all = await started
  assert.equal(all.length, 12)
  for (const { code, out } of all) {
    console.log(out)
    assert.equal(code, 0, out)
  }
}

test('W-141 on macOS in Firefox: the DevTools tab names the causes and keeps secrets out', () => passes(firefoxParts))

test('W-141 on macOS in Google Chrome: the DevTools tab names the causes and keeps secrets out',
  { skip: chrome ? false : 'Google Chrome is not installed' }, () => passes(chromeParts))
