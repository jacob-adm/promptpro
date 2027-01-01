// PromptPro's tab in the developer tools of the Google Chrome and Firefox installed on this Windows machine. It needs no
// installed PromptPro, so .github/workflows/windows-trial.yml runs it beside the trial of the app.
// Usage: node --test tests/windows/devtools.windows.mjs, with BROWSER=chrome or BROWSER=firefox
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { parts } from '../devtools/parts.mjs'

const { BROWSER, ProgramFiles, GECKOWEBDRIVER } = process.env
const PROGRAMS = {
  chrome: { E2E_CHROME: [ProgramFiles, process.env['ProgramFiles(x86)']].map(p => join(p ?? '', 'Google/Chrome/Application/chrome.exe')).find(existsSync) },
  firefox: { E2E_FIREFOX: join(ProgramFiles ?? '', 'Mozilla Firefox/firefox.exe'), E2E_GECKODRIVER: join(GECKOWEBDRIVER ?? '', 'geckodriver.exe') },
}[BROWSER]

test(`${BROWSER}: the PromptPro tab in the developer tools names the causes and keeps secrets out`, async () => {
  assert.ok(PROGRAMS, 'BROWSER must be chrome or firefox')
  for (const [name, program] of Object.entries(PROGRAMS)) assert.ok(program && existsSync(program), `${name}: ${program}`)
  // Two at a time: with four, the machine is so busy that a page really stops for a moment, which the tab then reports.
  const all = await parts(BROWSER, PROGRAMS, 2)
  assert.equal(all.length, 13)
  for (const { code, out } of all) assert.equal(code, 0, out)
})
