// Settings workflows, driven on the real app.
// Test names start with the workflow ID from docs/workflows.md.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, renameSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { answerDialog, launch, pressKeys, readClipboard, resetData, startDriver, stopDriver, writeClipboard } from './app.mjs'

before(startDriver)
after(stopDriver)

const APP = 'input[aria-label="App name"]'
const HOTKEY = 'button[aria-label="Record global hotkey"]'
const SOUNDS = '#setting-sounds'
const sleep = ms => new Promise(r => setTimeout(r, ms))

async function createPrompt(app, text) {
  await app.clickButton('New')
  await app.fill('#prompt-main-textarea', text)
  await app.clickCss('form button[type="submit"]')
  await app.seeText(text)
}

async function waitFor(what, ok) {
  for (let i = 0; i < 50 && !ok(); i++) await sleep(200)
  assert.ok(ok(), what)
}

test('W-60 Switch context by app (add and remove a rule)', async () => {
  resetData()
  const name = `Terminal${Date.now()}`
  let app = await launch()
  try {
    await app.go('Settings')
    const context = await app.run(`return [...document.querySelectorAll('select[aria-label="Context"] option')].map(o => o.textContent).pop()`)
    await app.fill(APP, name)
    await app.choose('select[aria-label="Context"]', context)
    await app.choose('select[aria-label="Insert method"]', 'Type it out')
    await app.clickButton('Add rule')
    await app.seeText(`→ ${context} · Type it out`)
    await app.quit()

    app = await launch()
    await app.go('Settings')
    await app.seeText(`→ ${context} · Type it out`)
    await app.clickCss(`button[aria-label="Remove rule for ${name}"]`)
    await app.neverText(name, 500)
    await app.quit()

    app = await launch()
    await app.go('Settings')
    await app.seeText('Switch by app')
    await app.neverText(name, 1500)
  } finally {
    await app.quit()
  }
})

test('W-61 Turn sounds on and off', async () => {
  resetData()
  let app = await launch()
  const checked = () => app.run(`return document.querySelector(arguments[0]).checked`, SOUNDS)
  try {
    await app.go('Settings')
    await app.seeText('Play a short sound')
    assert.equal(await checked(), true, 'sounds start on')
    await app.clickCss(SOUNDS)
    assert.equal(await checked(), false, 'sounds turned off')
    await app.quit()

    app = await launch()
    await app.go('Settings')
    await app.seeText('Play a short sound')
    assert.equal(await checked(), false, 'sounds stay off after a restart')
    await app.clickCss(SOUNDS)
    assert.equal(await checked(), true, 'sounds turned back on')
  } finally {
    await app.quit()
  }
})

test('W-62 Set a hotkey for a prompt', async () => {
  resetData()
  const text = `Hotkey prompt ${Date.now()}`
  let app = await launch()
  try {
    await createPrompt(app, text)
    await app.clickText(text)
    await app.clickCss(HOTKEY)
    await app.seeText('Press a combo')
    await app.press(HOTKEY, 'j', { code: 'KeyJ', ctrlKey: true, altKey: true })
    await app.seeText('Ctrl+Alt+J')
    // It works at once, without restarting the app: the prompt is inserted (and left on the clipboard).
    writeClipboard('before the hotkey')
    await new Promise(r => setTimeout(r, 1000)) // the key grab takes effect a moment after it is set
    await app.step('press the new hotkey', async () => pressKeys('ctrl', 'alt', 'j'))
    await app.step('the prompt is inserted', async () => {
      for (let i = 0; i < 25 && readClipboard() !== text; i++) await new Promise(r => setTimeout(r, 200))
      assert.equal(readClipboard(), text, 'the hotkey did nothing until the app restarted')
    })
    await app.quit()

    app = await launch()
    await app.clickText(text)
    await app.seeText('Ctrl+Alt+J')
    await app.clickButton('Clear')
    await app.seeText('None — click to set')
  } finally {
    await app.quit()
  }
})

test('W-63 See where data is stored and make a backup', async () => {
  resetData()
  const app = await launch()
  try {
    await app.go('Settings')
    const count = () => app.waitFor('backup count', `return (document.body.innerText.match(/Backups \\((\\d+)\\)/) || [])[1]`).then(Number)
    const before = await count()
    await app.clickButton('Back up now')
    const name = await app.waitFor('backup toast', `return (window.__e2eErrors || []).map(m => m.match(/Backed up to (\\S+)/)).filter(Boolean).map(m => m[1]).pop()`)
    await app.seeText(`Backups (${before + 1})`)
    // The backup list shows where backups are kept; the new file is there.
    await app.clickText(`Backups (${before + 1})`)
    await app.seeText(name)
    const dir = await app.waitFor('backup folder', `return [...document.querySelectorAll('details p')].map(p => p.innerText.trim()).find(t => t.includes('com.promptpro.dev'))`)
    await app.step(`${dir}/${name} exists`, async () => assert.ok(existsSync(join(dir, name)), `${name} is in ${dir}`))
  } finally {
    await app.quit()
  }
})

test('W-123 Restore a backup by following the manual, with prompts kept as files', async () => {
  resetData()
  const lost = `Lost prompt ${Date.now()}`
  const later = `Later prompt ${Date.now()}`
  const folder = mkdtempSync(join(tmpdir(), 'prompts-'))
  const files = () => readdirSync(folder).map(f => readFileSync(join(folder, f), 'utf8'))
  let app = await launch()
  let data, backup
  try {
    await createPrompt(app, lost)
    await app.step('set the prompts folder', async () => assert.ok(!(await app.ipc('set_prompts_folder', { folder })).err))
    await waitFor('the prompt is written as a file', () => files().some(t => t.includes(lost)))
    await app.go('Settings')
    await app.clickButton('Back up now')
    const name = await app.waitFor('backup toast', `return (window.__e2eErrors || []).map(m => m.match(/Backed up to (\\S+)/)).filter(Boolean).map(m => m[1]).pop()`)
    const dir = await app.waitFor('backup folder', `return [...document.querySelectorAll('details p')].map(p => p.textContent.trim()).find(t => t.includes('com.promptpro.dev'))`)
    backup = join(dir, name)
    data = dirname(dir)
    await app.go('Prompts')
    await answerDialog('OK', () => app.clickInCard(lost, 'Delete this prompt'))
    await waitFor('the deletion reaches the folder', () => !files().some(t => t.includes(lost)))
    await createPrompt(app, later)
  } finally {
    await app.quit()
  }

  // The manual's steps: quit, rename the database, copy the backup into its place, start.
  assert.ok(!existsSync(join(data, 'promptpro.db-journal')), 'quitting leaves no journal')
  renameSync(join(data, 'promptpro.db'), join(data, 'promptpro-before-restore.db'))
  copyFileSync(backup, join(data, 'promptpro.db'))

  app = await launch()
  try {
    await app.seeText(lost)
    await app.neverText(later, 500)
    await app.go('Settings')
    await app.seeText('Choose folder…') // file sync is off in a restored backup
    await sleep(10000) // several sync passes
    await app.go('Prompts')
    await app.seeText(lost)
    assert.ok(existsSync(join(data, 'promptpro-before-restore.db')), 'the replaced database is kept')
  } finally {
    await app.quit()
  }
})

test('W-64 Choose a prompts folder', async () => {
  // GTK's Select Folder dialog takes no keystrokes under Xvfb and has no path field, so the
  // pick itself is manual; the folder is set through the command the dialog's answer feeds.
  resetData()
  const text = `File prompt ${Date.now()}`
  const folder = mkdtempSync(join(tmpdir(), 'prompts-'))
  const app = await launch()
  try {
    await createPrompt(app, text)
    await app.step('set the prompts folder', async () => assert.ok(!(await app.ipc('set_prompts_folder', { folder })).err))
    await app.go('Settings')
    await app.seeText(folder)
    await app.step('the prompt is written as a file', () => waitFor(`a .md file in ${folder} holds the prompt`,
      () => readdirSync(folder).some(f => f.endsWith('.md') && readFileSync(join(folder, f), 'utf8').includes(text))))
    await app.clickButton('Turn off')
    await app.seeText('Choose folder…')
  } finally {
    await app.quit()
  }
})
