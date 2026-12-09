// Capture and Inbox workflows, driven on the real app with the real X clipboard.
// Test names start with the workflow ID from docs/workflows.md.
import { after, before, test } from 'node:test'
import { launch, openAgain, png, resetData, startDriver, stopDriver, writeClipboard, writeClipboardImage, writeClipboardWithFormats } from './app.mjs'

before(startDriver)
after(stopDriver)

const INBOX_ITEM = `[...document.querySelectorAll('main li, li')].some(li => li.querySelector('pre') && li.innerText.includes(arguments[0]))`

/** Waits until an Inbox entry shows `text`. */
const seeItem = (app, text) => app.step(`Inbox item "${text}"`, () => app.waitFor(`an Inbox item showing "${text}"`, `return ${INBOX_ITEM}`, text))

/** Copies `text` the way another application would, and waits for it in the Inbox. */
async function copyAndSee(app, text) {
  writeClipboard(text)
  await seeItem(app, text)
}

/** Clicks the button labelled `label` on the Inbox entry showing `text`. */
function clickOnItem(app, text, label) {
  return app.step(`"${label}" on "${text}"`, async () => {
    await app.waitFor(`"${label}" on "${text}"`, `
      const li = [...document.querySelectorAll('li')].find(li => li.innerText.includes(arguments[0]))
      const b = li && [...li.querySelectorAll('button')].find(b => b.innerText.trim() === arguments[1])
      if (b) b.setAttribute('data-e2e', 'item-action')
      return !!b`, text, label)
    await app.clickCss('[data-e2e="item-action"]')
    await app.run(`document.querySelector('[data-e2e="item-action"]')?.removeAttribute('data-e2e')`)
  })
}

test('W-20 A copied text appears in the Inbox', async () => {
  resetData()
  const app = await launch()
  try {
    await app.go('Inbox')
    await copyAndSee(app, `Notes from the design review ${Date.now()}`)
  } finally {
    await app.quit()
  }
})

test('W-99 A new install asks before capturing, and nothing is captured until capture is turned on', async () => {
  resetData()
  const app = await launch({ firstRun: 'leave' })
  try {
    await app.seeText('Keep what you copy?')
    const before = `Copied before answering ${Date.now()}`
    writeClipboard(before)
    await new Promise(r => setTimeout(r, 2500)) // the watcher polls every 400 ms
    const { ok: stored } = await app.ipc('get_inbox', { trash: false })
    if (stored.some(i => i.text === before)) throw new Error('a clip was captured before capture was turned on')

    await app.clickButton('Turn on capture')
    await app.waitFor('the first-run card to close', `return !document.querySelector('[aria-labelledby="first-run-capture-title"]')`)
    await app.go('Inbox')
    await copyAndSee(app, `Copied after turning capture on ${Date.now()}`)
  } finally {
    await app.quit()
  }
})

test('W-21 Pause capture, copy text, and it does not appear', async () => {
  resetData()
  const app = await launch()
  try {
    await app.go('Inbox')
    await app.clickButton('Pause capture')
    await app.seeText('Capture paused')
    const hidden = `Copied while paused ${Date.now()}`
    writeClipboard(hidden)
    await app.neverText(hidden)

    await app.clickButton('Resume capture')
    await copyAndSee(app, `Copied after resuming ${Date.now()}`)
  } finally {
    await app.quit()
  }
})

test('W-98 Text a password manager marks private is not captured', async () => {
  resetData()
  const app = await launch()
  try {
    await app.go('Inbox')
    const marked = `Copied from a password manager ${Date.now()}`
    await writeClipboardWithFormats(marked, ['x-kde-passwordManagerHint'])
    await app.neverText(marked)

    // The same owner without the marker is captured, so the skip comes from the marker.
    const unmarked = `Copied from an editor ${Date.now()}`
    await writeClipboardWithFormats(unmarked, [])
    await seeItem(app, unmarked)
  } finally {
    await app.quit()
  }
})

test('W-22 Delete an Inbox item and restore it from the bin', async () => {
  resetData()
  const text = `Draft reply to the supplier ${Date.now()}`
  const app = await launch()
  try {
    await app.go('Inbox')
    await copyAndSee(app, text)
    await clickOnItem(app, text, 'Delete')
    await app.noText(text)
    await app.clickButton('Trash')
    await seeItem(app, text)
    await clickOnItem(app, text, 'Restore')
    await app.noText(text)
    await app.clickButton('Inbox')
    await seeItem(app, text)
  } finally {
    await app.quit()
  }
})

test('W-23 Empty the Inbox bin', async () => {
  resetData()
  const text = `Meeting link to throw away ${Date.now()}`
  let app = await launch()
  try {
    await app.go('Inbox')
    await copyAndSee(app, text)
    await clickOnItem(app, text, 'Delete')
    await app.clickButton('Trash')
    await seeItem(app, text)
    await app.clickButton('Empty trash')
    await app.seeText('Trash is empty.')
  } finally {
    await app.quit()
  }
  app = await launch()
  try {
    await app.go('Inbox')
    await app.clickButton('Trash')
    await app.seeText('Trash is empty.')
    await app.clickButton('Inbox')
    await app.noText(text)
  } finally {
    await app.quit()
  }
})

test('W-24 Turn an Inbox item into a prompt', async () => {
  resetData()
  const text = `Rewrite this paragraph in plain English ${Date.now()}`
  const app = await launch()
  try {
    await app.go('Inbox')
    await copyAndSee(app, text)
    await clickOnItem(app, text, 'Save as prompt')
    await app.go('Prompts')
    await app.waitFor(`a prompt card showing "${text}"`,
      `return [...document.querySelectorAll('div')].some(d => d.querySelector('button[aria-label="Delete this prompt"]') && d.innerText.includes(arguments[0]))`, text)
  } finally {
    await app.quit()
  }
})

test('W-25 A copied image appears in the Inbox', async () => {
  resetData()
  const app = await launch()
  try {
    await app.go('Inbox')
    writeClipboardImage(png(40, 30, [200, 60, 20]))
    await app.step('picture in the Inbox', () => app.waitFor('an Inbox picture of 40×30',
      `return [...document.querySelectorAll('li img')].some(i => i.alt.startsWith('Image 40×30') && i.naturalWidth === 40)`))
  } finally {
    await app.quit()
  }
})

test('W-82 Pause or resume capture from the launcher action (--toggle-capture)', async () => {
  resetData()
  const app = await launch()
  try {
    await app.go('Inbox')
    await app.seeText('Pause capture')
    if (openAgain('--toggle-capture') !== 0) throw new Error('promptpro --toggle-capture failed')
    // The open page follows, and saving the filters on it does not turn capture on again.
    await app.seeText('Resume capture')
    await app.clickText('Privacy filters')
    await app.replace('#ignored-apps', 'Signal')
    await app.clickButton('Save filters')
    await app.step('the saved filters', () => app.waitFor('the saved filters', `return document.body.innerText.includes('Capture settings saved')`))
    const { ok: stored } = await app.ipc('get_capture_settings')
    if (!stored?.paused || stored.ignoredApps.join() !== 'Signal') throw new Error(`stored after Save filters: ${JSON.stringify(stored)}`)
    await app.seeText('Resume capture')
    const hidden = `Copied after the launcher paused capture ${Date.now()}`
    writeClipboard(hidden)
    await app.neverText(hidden)

    if (openAgain('--toggle-capture') !== 0) throw new Error('promptpro --toggle-capture failed')
    await copyAndSee(app, `Copied after the launcher resumed capture ${Date.now()}`)
  } finally {
    await app.quit()
  }
})
