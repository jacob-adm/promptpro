// Prompt workflows, driven on the real app. Test names start with the workflow ID
// from docs/workflows.md; tests/unit/workflowInventory.test.ts keeps the two in step.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { answerDialog, launch, openAgain, readClipboard, resetData, running, startDriver, stopDriver, writeClipboard } from './app.mjs'

before(startDriver)
after(stopDriver)

const CARD = `[...document.querySelectorAll('div')].some(d => d.querySelector('button[aria-label="Delete this prompt"]') && d.innerText.includes(arguments[0]))`

/** Waits until a prompt card in the list shows `text`. */
const seeCard = (app, text) => app.step(`card "${text}"`, () => app.waitFor(`a card showing "${text}"`, `return ${CARD}`, text))

/**
 * Waits until no prompt card shows `text`. While a change is being saved the list shows grey placeholders
 * and no card at all, so those must be gone too: a test that quits then would lose the change.
 */
const noCard = (app, text) => app.step(`no card "${text}"`, () => app.waitFor(`no card showing "${text}"`, `return !document.querySelector('div.space-y-3.animate-pulse') && !(${CARD})`, text))

test('W-01 Create a prompt and find it again after a restart', async () => {
  resetData()
  const text = `Review this diff for bugs ${Date.now()}`
  let app = await launch()
  try {
    await app.clickButton('New')
    await app.fill('#prompt-main-textarea', text)
    await app.clickCss('form button[type="submit"]') // the empty list also shows a "Create Prompt" button
    await seeCard(app, text)
  } finally {
    await app.quit()
  }

  app = await launch()
  try {
    await seeCard(app, text)
  } finally {
    await app.quit()
  }
})

/** Creates a prompt through the editor and waits for it in the list. */
async function createPrompt(app, text) {
  await app.clickButton('New')
  await app.fill('#prompt-main-textarea', text)
  await app.clickCss('form button[type="submit"]')
  await seeCard(app, text)
}

test('W-02 Edit a prompt and keep the change after a restart', async () => {
  resetData()
  const before = `Summarise this thread ${Date.now()}`
  const after = `${before} in three bullet points`
  let app = await launch()
  try {
    await createPrompt(app, before)
    await app.clickText(before)
    await app.replace('#prompt-main-textarea', after)
    await app.clickCss('form button[type="submit"]')
    await seeCard(app, after)
  } finally {
    await app.quit()
  }
  app = await launch()
  try {
    await seeCard(app, after)
  } finally {
    await app.quit()
  }
})

test('W-03 Delete a prompt (Cancel keeps it)', async () => {
  resetData()
  const keep = `Keep me ${Date.now()}`
  const gone = `Delete me ${Date.now()}`
  let app = await launch()
  try {
    await createPrompt(app, keep)
    await createPrompt(app, gone)
    await answerDialog('Cancel', () => app.clickInCard(gone, 'Delete this prompt'))
    await answerDialog('Cancel', () => app.clickInCard(gone, 'Delete this prompt')) // a second dialog opens, so the first was answered
    await seeCard(app, gone) // Cancel keeps it
    await answerDialog('OK', () => app.clickInCard(gone, 'Delete this prompt'))
    await noCard(app, gone)
    await seeCard(app, keep)
  } finally {
    await app.quit()
  }
  app = await launch()
  try {
    await seeCard(app, keep)
    await noCard(app, gone)
  } finally {
    await app.quit()
  }
})

test('W-04 Mark a prompt as a favourite and filter by Favorites', async () => {
  resetData()
  const fav = `Favourite prompt ${Date.now()}`
  const other = `Ordinary prompt ${Date.now()}`
  let app = await launch()
  try {
    await createPrompt(app, fav)
    await createPrompt(app, other)
    await app.clickInCard(fav, 'Favorite')
    await app.clickButton('Favorites')
    await seeCard(app, fav)
    await noCard(app, other)
  } finally {
    await app.quit()
  }
  app = await launch()
  try {
    await app.clickButton('Favorites')
    await seeCard(app, fav)
    await noCard(app, other)
  } finally {
    await app.quit()
  }
})

test('W-05 Search prompts by text', async () => {
  resetData()
  const hit = `Explain this regex ${Date.now()}`
  const miss = `Write a haiku ${Date.now()}`
  const app = await launch()
  try {
    await createPrompt(app, hit)
    await createPrompt(app, miss)
    await app.fill('input[placeholder^="Search prompts"]', 'regex')
    await seeCard(app, hit)
    await noCard(app, miss)
  } finally {
    await app.quit()
  }
})

test('W-80 Open PromptPro and see its window', async () => {
  resetData()
  const app = await launch()
  try {
    const [w, h] = await app.run('return [innerWidth, innerHeight]')
    assert.ok(w >= 600 && h >= 400, `window is ${w}x${h}`)
    await app.seeText('Prompts')
  } finally {
    await app.quit()
  }
})

test('W-83 Open PromptPro a second time and get the same window back', async () => {
  resetData()
  const text = `Still here ${Date.now()}`
  const app = await launch()
  try {
    await createPrompt(app, text)
    assert.equal(openAgain(), 0, 'the second launch hands over and exits')
    assert.equal(running(), 1, 'only one PromptPro runs')
    await seeCard(app, text)
  } finally {
    await app.quit()
  }
})

test('W-06 Put a prompt in a category and browse by category', async () => {
  resetData()
  const email = `Draft a polite follow-up email ${Date.now()}`
  const code = `Explain this stack trace ${Date.now()}`
  const app = await launch()
  try {
    await app.clickButton('New')
    await app.fill('#prompt-main-textarea', email)
    await app.replace('#prompt-category', 'Writing/Email')
    await app.clickCss('form button[type="submit"]')
    await seeCard(app, email)
    await createPrompt(app, code)
    await app.clickButton('Writing')
    await seeCard(app, email)
    await noCard(app, code)
  } finally {
    await app.quit()
  }
})

test('W-07 Create a context and save a prompt in it', async () => {
  resetData()
  const name = `Client work ${Date.now() % 10000}`
  const inside = `Prompt for the client ${Date.now()}`
  const outside = `General prompt ${Date.now()}`
  const app = await launch()
  try {
    // The panel starts open on wide windows and folded on narrow ones: unfold it only if folded.
    const folded = await app.run(`return [...document.querySelectorAll('details')].some(d => !d.open && d.querySelector('summary')?.innerText.trim().toUpperCase() === 'CONTEXTS')`)
    if (folded) await app.clickText('Contexts')
    await app.fill('input[placeholder="New workspace context..."]', name)
    await app.clickButton('Add')
    await app.seeText(name)
    await createPrompt(app, outside)
    await app.clickButton('New')
    await app.fill('#prompt-main-textarea', inside)
    await app.choose('#prompt-context', name)
    await app.clickCss('form button[type="submit"]')
    await seeCard(app, inside)
    await app.clickButton(name)
    await seeCard(app, inside)
    await noCard(app, outside)
    await app.step('the chosen context is marked active', () => app.waitFor('"active" beside the context',
      `return [...document.querySelectorAll('button')].some(b => b.innerText.includes(arguments[0]) && b.innerText.includes('active'))`, name))
  } finally {
    await app.quit()
  }
})

// The preview and Copy result use what is really on the clipboard, as inserting does.
test('W-08 Preview a prompt with {{clipboard}} filled in', async () => {
  resetData()
  const clip = `Standup notes ${Date.now()}`
  writeClipboard(clip)
  const app = await launch()
  try {
    await app.clickButton('New')
    await app.fill('#prompt-main-textarea', 'Summarise: {{clipboard}}')
    await app.clickButton('Live Preview')
    await app.seeText(`Summarise: ${clip}`)
  } finally {
    await app.quit()
  }
})

test('W-09 Copy the resolved prompt to the clipboard', async () => {
  resetData()
  const clip = `Release checklist ${Date.now()}`
  writeClipboard(clip)
  const app = await launch()
  try {
    await app.clickButton('New')
    await app.fill('#prompt-main-textarea', 'Summarise: {{clipboard}}')
    await app.clickButton('Copy result') // under the editor, beside the preview
    await app.step('clipboard holds the resolved prompt', async () => {
      for (let i = 0; i < 25; i++) {
        if (readClipboard() === `Summarise: ${clip}`) return
        await new Promise(r => setTimeout(r, 200))
      }
      throw new Error(`clipboard holds ${JSON.stringify(readClipboard())}`)
    })
  } finally {
    await app.quit()
  }
})

test('W-115 The editor marks hidden characters in a prompt and Remove them drops them', async () => {
  resetData()
  // A zero-width space and a right-to-left override: both invisible, both read by a model.
  const zwsp = String.fromCodePoint(0x200B), rlo = String.fromCodePoint(0x202E)
  const app = await launch()
  try {
    await app.clickButton('New')
    await app.fill('#prompt-main-textarea', `Editor hidden${zwsp} end${rlo}`)
    await app.seeText('2 hidden characters a model would read but you cannot see')
    await app.step('each one is marked', () => app.waitFor('the marked text',
      `return document.querySelector('[data-testid="hidden-marked"]')?.textContent === arguments[0]`,
      'Editor hidden\u27E6U+200B\u27E7 end\u27E6U+202E\u27E7'))
    await app.clickButton('Remove them')
    await app.step('the prompt keeps only what can be seen', () => app.waitFor('the clean text',
      `return document.querySelector('#prompt-main-textarea').value === arguments[0] && !document.querySelector('[data-testid="hidden-marked"]')`,
      'Editor hidden end'))
  } finally {
    await app.quit()
  }
})

test('W-11 Export prompts to a file and import them back', async () => {
  resetData()
  const file = `/tmp/promptpro-w11-${Date.now()}.json`
  const one = `Exported prompt one ${Date.now()}`
  const two = `Exported prompt two ${Date.now()}`
  let app = await launch()
  try {
    await createPrompt(app, one)
    await createPrompt(app, two)
    await app.clickCss('nav[aria-label="Main"] a[href="/settings"]')
    await answerDialog('Save', () => app.clickButton('Export prompts…'), file)
    await app.seeText('Exported 2 prompts')
    assert.ok(existsSync(file), `${file} was written`)
    assert.match(readFileSync(file, 'utf8'), new RegExp(one))
  } finally {
    await app.quit()
  }

  resetData() // a fresh install with no prompts
  app = await launch()
  try {
    await noCard(app, one)
    await app.clickCss('nav[aria-label="Main"] a[href="/settings"]')
    await answerDialog('Open', () => app.clickButton('Import prompts…'), file)
    await app.seeText('2 added')
    await app.clickCss('nav[aria-label="Main"] a[href="/"]')
    await seeCard(app, one)
    await seeCard(app, two)
  } finally {
    await app.quit()
  }
})

test('W-10 See a prompt\'s version history and restore a checkpoint', async () => {
  resetData()
  const first = `Version one of the prompt ${Date.now()}`
  const second = `Version two, reworded ${Date.now()}`
  let app = await launch()
  try {
    await createPrompt(app, first)
    await app.clickText(first)
    await app.seeValue('#prompt-main-textarea', first)
    await app.fill('#prompt-notes', 'first draft')
    // On a wide window the "Prompt created" toast sits over the editor's buttons until it fades.
    await app.waitFor('the toast has faded', `return !document.querySelector('[data-sonner-toast]')`)
    await app.clickButton('Checkpoint Version')
    await app.seeText('Saved checkpoint v1')
    await app.replace('#prompt-main-textarea', second)
    await app.clickCss('form button[type="submit"]')
    await seeCard(app, second)

    await app.clickText(second)
    await app.clickText('History (1)')
    await app.seeText('first draft')
    await app.clickButton('Restore')
    await app.clickCss('form button[type="submit"]')
    await seeCard(app, first)
    await noCard(app, second)
  } finally {
    await app.quit()
  }
  app = await launch()
  try {
    await seeCard(app, first)
  } finally {
    await app.quit()
  }
})

test('W-131 Change a prompt without a checkpoint and restore the text it had', async () => {
  resetData()
  const first = `The wording worth keeping ${Date.now()}`
  const second = `A careless rewrite ${Date.now()}`
  const app = await launch()
  try {
    await createPrompt(app, first)
    await app.clickText(first)
    await app.seeValue('#prompt-main-textarea', first)
    await app.clickText('History (0)')
    await app.seeText('No earlier versions yet')
    await app.replace('#prompt-main-textarea', second)
    await app.clickCss('form button[type="submit"]')
    await seeCard(app, second)

    await app.clickText(second)
    await app.clickText('History (1)')
    await app.seeText('Saved automatically')
    await app.clickButton('Restore')
    await app.seeValue('#prompt-main-textarea', first)
    await app.clickCss('form button[type="submit"]')
    await seeCard(app, first)
    await noCard(app, second)
  } finally {
    await app.quit()
  }
})

test('W-132 Restore a deleted prompt with its history, or delete it permanently', async () => {
  resetData()
  const first = `The first wording ${Date.now()}`
  const second = `The second wording ${Date.now()}`
  let app = await launch()
  try {
    await createPrompt(app, first)
    await app.clickText(first)
    await app.seeValue('#prompt-main-textarea', first)
    await app.replace('#prompt-main-textarea', second)
    await app.clickCss('form button[type="submit"]')
    await seeCard(app, second)
    await answerDialog('OK', () => app.clickInCard(second, 'Delete this prompt'))
    await noCard(app, second)
  } finally {
    await app.quit()
  }
  app = await launch() // a deleted prompt can still be restored after a restart
  try {
    await app.clickText('Recently deleted (1)')
    await app.clickButton('Restore')
    await seeCard(app, second)
    await app.clickText(second)
    await app.clickText('History (1)')
    await app.seeText(first)

    await answerDialog('OK', () => app.clickInCard(second, 'Delete this prompt'))
    await noCard(app, second)
    await app.waitFor('an empty editor', `return document.querySelector('#prompt-main-textarea')?.value === ''`) // the prompt was open in it
    await app.clickText('Recently deleted (1)')
    await answerDialog('Cancel', () => app.clickButton('Delete permanently'))
    await app.seeText('Kept for 30 days') // the heading is shown in capitals
    await answerDialog('OK', () => app.clickButton('Delete permanently'))
    await app.waitFor('the list is gone', `return !document.body.innerText.toLowerCase().includes('recently deleted')`)
  } finally {
    await app.quit()
  }
})
