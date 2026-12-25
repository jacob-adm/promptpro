// Command Deck, command palette and launcher workflows, driven on the real app.
// Test names start with the workflow ID from docs/workflows.md.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, openAgain, pressKeys, readClipboard, resetData, startDriver, stopDriver } from './app.mjs'

before(startDriver)
after(stopDriver)

const SEARCH = 'input[aria-label="Search prompts"]'
const sleep = ms => new Promise(r => setTimeout(r, ms))

async function createPrompt(app, text) {
  await app.clickButton('New')
  await app.fill('#prompt-main-textarea', text)
  await app.clickCss('form button[type="submit"]')
  await app.seeText(text)
}

/** Opens the Deck with the launcher action and switches the driver to it. */
async function openDeck(app) {
  const known = await app.windows()
  assert.equal(openAgain('--deck'), 0, 'promptpro --deck exits 0')
  await app.switchToNew(known)
  await app.find(SEARCH)
}

test('W-50 Open the Deck from the launcher action (--deck)', async () => {
  resetData()
  const app = await launch()
  try {
    await openDeck(app)
    await app.step('the Deck is visible', () => app.waitFor('visible Deck', `return document.visibilityState === 'visible' && !!document.querySelector(arguments[0]).getClientRects().length`, SEARCH))
  } finally {
    await app.quit()
  }
})

test('W-53 Open the Deck with its global shortcut', async () => {
  resetData()
  const app = await launch()
  try {
    const known = await app.windows()
    // Ctrl+Shift+Space on Linux and Windows (Cmd+Shift+Space on macOS), pressed on the X display as in any app.
    await app.step('press the Deck shortcut', async () => pressKeys('ctrl', 'shift', 'space'))
    await app.switchToNew(known)
    await app.find(SEARCH)
    await app.step('the Deck is visible', () => app.waitFor('visible Deck', `return document.visibilityState === 'visible' && !!document.querySelector(arguments[0]).getClientRects().length`, SEARCH))
  } finally {
    await app.quit()
  }
})

// The other tests run without a window manager, where any window that asks gets the keyboard.
test('W-53 The Deck and the form of a prompt hotkey take the keyboard from another app and give it back', async () => {
  resetData()
  const typed = join(mkdtempSync(join(tmpdir(), 'other-app-')), 'typed')
  const x = (...args) => spawnSync('xdotool', args, { encoding: 'utf8' }).stdout.trim()
  const holds = (what, text) => app.step(what, async () => {
    const read = () => (existsSync(typed) ? readFileSync(typed, 'utf8') : '')
    for (let i = 0; i < 50 && read() !== text; i++) await sleep(100)
    assert.equal(read(), text)
  })
  const helpers = [spawn('openbox', [], { stdio: 'ignore' })]
  let app
  try {
    await sleep(1000)
    app = await launch()
    await createPrompt(app, 'Hi {{name}}, we are open.')
    const [prompt] = (await app.ipc('get_prompts')).ok
    assert.ok(!(await app.ipc('set_prompt_hotkey', { promptId: prompt.id, accelerator: 'Ctrl+Alt+J' })).err)
    helpers.push(spawn('python3', ['tests/e2e-app/other_app.py', typed], { stdio: 'ignore' }))
    x('search', '--sync', '--onlyvisible', '--name', '^Other app$', 'windowactivate', '--sync')
    x('type', 'A')
    await holds('the other app has the keyboard', 'A')

    pressKeys('ctrl', 'alt', 'j')
    await sleep(2000)
    x('type', 'Lea')
    x('key', 'Return')
    await holds('the name went into the form, and the filled prompt into the other app', 'AHi Lea, we are open.')

    pressKeys('ctrl', 'shift', 'space')
    await sleep(2000)
    x('type', 'zzz')
    await holds('what is typed in the Deck stays out of the other app', 'AHi Lea, we are open.')
    x('key', 'Escape')
    await sleep(700)
    x('key', 'Escape')
    await sleep(700)
    x('type', 'B')
    await holds('the other app has the keyboard again', 'AHi Lea, we are open.B')
  } finally {
    for (const helper of helpers) helper.kill()
    await app?.quit()
  }
})

test('W-51 Find a prompt in the Deck and copy it (Alt+Enter)', async () => {
  resetData()
  const text = `Deck prompt ${Date.now()}`
  const app = await launch()
  try {
    await createPrompt(app, `Other prompt ${Date.now()}`)
    await createPrompt(app, text)
    await openDeck(app)
    await app.fill(SEARCH, 'Deck prompt')
    await app.seeText(text)
    await app.neverText('Other prompt', 500)
    await app.press(SEARCH, 'Enter', { altKey: true })
    await app.step('the prompt is on the clipboard', async () => {
      for (let i = 0; i < 50 && readClipboard() !== text; i++) await sleep(200)
      assert.equal(readClipboard(), text)
    })
  } finally {
    await app.quit()
  }
})

test('W-111 Use a prompt with blanks from the Deck: it asks for each one, then copies the filled prompt', async () => {
  resetData()
  const stamp = Date.now()
  const text = `Deck blanks ${stamp}: write about {{topic}} for [PROMPTOPTIONS="Audience" OPTIONS="engineers|lawyers"] at {{tone=formal}}, {{length:short|long}}`
  const filled = `Deck blanks ${stamp}: write about caching for lawyers at formal, short`
  const app = await launch()
  try {
    await createPrompt(app, text)
    await openDeck(app)
    await app.fill(SEARCH, `Deck blanks ${stamp}`)
    await app.press(SEARCH, 'Enter', { altKey: true })
    await app.seeText('Fill in the blanks')
    await app.seeValue('input[name="tone"]', 'formal')
    await app.step('nothing is copied before the blanks are filled', async () => {
      await sleep(500)
      assert.notEqual(readClipboard(), filled)
      assert.ok(!readClipboard().includes('{{topic}}'), 'the raw prompt was copied')
    })
    await app.fill('input[name="topic"]', 'caching')
    await app.choose('select[name="Audience"]', 'lawyers')
    await app.step('the form shows the filled prompt', () =>
      app.waitFor('the filled text', `return document.querySelector('[aria-label="Text it will insert"]')?.textContent === arguments[0]`, filled))
    await app.clickButton('Copy')
    await app.step('the filled prompt is on the clipboard', async () => {
      for (let i = 0; i < 50 && readClipboard() !== filled; i++) await sleep(200)
      assert.equal(readClipboard(), filled)
    })
  } finally {
    await app.quit()
  }
})

test('W-114 A prompt with hidden characters asks before the Deck inserts it, and Strip and insert drops them', async () => {
  resetData()
  const stamp = Date.now()
  // A zero-width space and a right-to-left override: both invisible, both read by a model.
  const zwsp = String.fromCodePoint(0x200B), rlo = String.fromCodePoint(0x202E)
  const text = `Deck hidden ${stamp}${zwsp} end${rlo}`
  const app = await launch()
  try {
    await createPrompt(app, text)
    await openDeck(app)
    await app.fill(SEARCH, `Deck hidden ${stamp}`)
    await app.press(SEARCH, 'Enter', { altKey: true })
    await app.seeText('2 hidden characters in this text')
    await app.step('the marked text is shown and nothing is copied yet', async () => {
      await app.waitFor('the marked text', `return document.querySelector('[aria-label="Text with hidden characters marked"]')?.textContent === arguments[0]`,
        `Deck hidden ${stamp}\u27E6U+200B\u27E7 end\u27E6U+202E\u27E7`)
      await sleep(500)
      assert.ok(!readClipboard().startsWith(`Deck hidden ${stamp}`), 'copied before the person chose')
    })
    await app.clickButton('Strip and insert')
    await app.step('the clean text is on the clipboard', async () => {
      const want = `Deck hidden ${stamp} end`
      for (let i = 0; i < 50 && readClipboard() !== want; i++) await sleep(200)
      assert.equal(readClipboard(), want)
    })
  } finally {
    await app.quit()
  }
})

test('W-112 Use a prompt with blanks from its hotkey: the Deck opens on its form, then inserts the filled prompt', async () => {
  resetData()
  const stamp = Date.now()
  const text = `Hotkey blanks ${stamp}: write about {{topic}} at {{tone=formal}}`
  const filled = `Hotkey blanks ${stamp}: write about caching at formal`
  const app = await launch()
  try {
    await createPrompt(app, text)
    const { ok: prompts } = await app.ipc('get_prompts')
    const id = prompts.find(p => p.text === text).id
    assert.deepEqual(await app.ipc('set_prompt_hotkey', { promptId: id, accelerator: 'Ctrl+Alt+J' }), { ok: null })
    const known = await app.windows()
    // The key grab takes effect on the display a moment after the hotkey is set; a person presses it later.
    await sleep(1000)
    await app.step('press the hotkey, as a person does in any app', async () => pressKeys('ctrl', 'alt', 'j'))
    await app.switchToNew(known)
    await app.seeText('Fill in the blanks')
    await app.seeValue('input[name="tone"]', 'formal')
    assert.ok(!readClipboard().includes(`Hotkey blanks ${stamp}`), 'something was inserted before the blanks were filled')
    await app.fill('input[name="topic"]', 'caching')
    await app.step('the form shows the filled prompt', () =>
      app.waitFor('the filled text', `return document.querySelector('[aria-label="Text it will insert"]')?.textContent === arguments[0]`, filled))
    await app.clickButton('Paste')
    await app.step('the filled prompt is inserted (and left on the clipboard)', async () => {
      for (let i = 0; i < 50 && readClipboard() !== filled; i++) await sleep(200)
      assert.equal(readClipboard(), filled)
    })
  } finally {
    await app.quit()
  }
})

const PALETTE = 'input[placeholder^="Type a command"]'

/** Opens the palette with Ctrl+K and filters it to `query`. */
async function palette(app, query) {
  await app.press('body', 'k', { ctrlKey: true })
  await app.fill(PALETTE, query)
}

test('W-54 Open the palette with Cmd/Ctrl+K and run an action', async () => {
  resetData()
  const text = `Palette prompt ${Date.now()}`
  const app = await launch()
  try {
    await createPrompt(app, text)
    await app.go('Clip queue')

    await palette(app, 'Open Text Inspector')
    await app.press(PALETTE, 'Enter')
    await app.seeText('Count characters, words and tokens')

    // A prompt chosen in the palette opens in the editor.
    await palette(app, 'Palette prompt')
    await app.press(PALETTE, 'Enter')
    await app.seeValue('#prompt-main-textarea', text)

    // No action claims to pop the queue on paste.
    await palette(app, 'Auto-Advance')
    await app.neverText('Toggle Auto-Advance', 500)
  } finally {
    await app.quit()
  }
})

test('W-81 Open a blank prompt from the launcher action (--new-prompt)', async () => {
  resetData()
  const text = `Open prompt ${Date.now()}`
  const app = await launch()
  try {
    await createPrompt(app, text)
    await app.clickText(text)
    await app.seeValue('#prompt-main-textarea', text)
    await app.go('Inbox')
    assert.equal(openAgain('--new-prompt'), 0, 'promptpro --new-prompt exits 0')
    await app.find('#prompt-main-textarea')
    await app.seeValue('#prompt-main-textarea', '')
  } finally {
    await app.quit()
  }
})
