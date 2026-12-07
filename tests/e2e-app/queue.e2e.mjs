// Clip queue workflows, driven on the real app with the real X clipboard.
// Test names start with the workflow ID from docs/workflows.md.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { answerDialog, launch, readClipboard, resetData, startDriver, stopDriver, writeClipboard } from './app.mjs'

before(startDriver)
after(stopDriver)

const ADD = 'textarea[placeholder="Type or paste text…"]'
const SCRATCHPAD = 'textarea[placeholder^="Draft or collect clips here"]'
const sleep = ms => new Promise(r => setTimeout(r, ms))

/** Opens the Clip queue and empties it, so a test sees only the clips it adds. */
async function openEmptyQueue(app) {
  await app.go('Clip queue')
  const count = await app.run(`return Number((document.body.innerText.match(/Active Queue \\((\\d+)\\)/) || [])[1] || 0)`)
  if (count > 0) {
    await answerDialog('OK', () => app.clickCss('button[title="Clear every clip from the queue"]'))
    await app.seeText('Active Queue (0)')
  }
}

async function addClip(app, text) {
  await app.fill(ADD, text)
  await app.clickButton('Add to queue')
  await app.seeText(text)
}

/** Asserts that the row labelled "Next to paste" holds `text`. */
async function seeNextToPaste(app, text) {
  await app.step(`"${text}" is labelled Next to paste`, async () => {
    const row = await app.run(`const label = [...document.querySelectorAll('span')].find(s => s.textContent.trim() === 'Next to paste')
      return label ? label.closest('.group').innerText : null`)
    assert.ok(row && row.includes(text), `Next to paste row: ${JSON.stringify(row)}`)
  })
}

/** Presses "Copy next clip" and waits until the clipboard holds `text`. */
async function copyNext(app, text) {
  await app.clickButton('Copy next clip')
  await app.step(`clipboard holds "${text}"`, async () => {
    for (let i = 0; i < 25; i++) {
      if (readClipboard() === text) return
      await sleep(200)
    }
    throw new Error(`clipboard holds ${JSON.stringify(readClipboard())}`)
  })
}

test('W-30 Add clips and copy them out oldest first', async () => {
  resetData()
  const first = `First clip ${Date.now()}`, second = `Second clip ${Date.now()}`
  const app = await launch()
  try {
    await openEmptyQueue(app)
    await addClip(app, first)
    await addClip(app, second)
    await app.clickButton('Oldest first')
    await seeNextToPaste(app, first)
    await copyNext(app, first)
    await seeNextToPaste(app, second)
    await copyNext(app, second)
  } finally {
    await app.quit()
  }
})

test('W-31 Switch to newest first', async () => {
  resetData()
  const first = `Older clip ${Date.now()}`, second = `Newer clip ${Date.now()}`
  const app = await launch()
  try {
    await openEmptyQueue(app)
    await addClip(app, first)
    await addClip(app, second)
    await app.clickButton('Newest first')
    await seeNextToPaste(app, second)
    await copyNext(app, second)
    await seeNextToPaste(app, first)
    await copyNext(app, first)
  } finally {
    await app.quit()
  }
})

test('W-32 Pin a clip and find it under Pinned after a restart', async () => {
  resetData()
  const text = `Standard sign-off ${Date.now()}`
  let app = await launch()
  try {
    await openEmptyQueue(app)
    await addClip(app, text)
    await app.clickInCard(text, 'Pin clip')
    await app.seeText('Pinned (1)')
  } finally {
    await app.quit()
  }
  app = await launch()
  try {
    await app.go('Clip queue')
    await app.clickButton('Pinned')
    await app.seeText(text)
  } finally {
    await app.quit()
  }
})

test('W-33 Remove a clip and restore it from the Recycle Bin', async () => {
  resetData()
  const text = `Address to keep after all ${Date.now()}`
  const app = await launch()
  try {
    await openEmptyQueue(app)
    await addClip(app, text)
    await app.clickInCard(text, 'Move clip to Recycle Bin')
    await app.seeText('Active Queue (0)')
    await app.clickButton('Recycle Bin')
    await app.clickInCard(text, 'Restore clip back into active queue')
    await app.clickButton('Active Queue')
    await app.seeText('Active Queue (1)')
    await app.seeText(text)
  } finally {
    await app.quit()
  }
})

/** Sets the clip search box to exactly `text` ('' clears it). */
async function searchClips(app, text) {
  await app.step(`search clips for "${text}"`, async () => {
    await app.run(`
      const el = document.querySelector('input[placeholder="Search clips..."]')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, arguments[0])
      el.dispatchEvent(new Event('input', { bubbles: true }))`, text)
  })
}

/** The page's visible text (call with the search cleared to see the whole queue). */
const queueTexts = app => app.run(`return document.body.innerText`)

test('W-37 Remove and batch-delete clips while a search filters the queue', async () => {
  resetData()
  const t = Date.now(), alpha = `alpha clip ${t}`, bravo = `bravo clip ${t}`, charlie = `charlie clip ${t}`
  const app = await launch()
  try {
    await openEmptyQueue(app)
    for (const c of [alpha, bravo, charlie]) await addClip(app, c)

    // Remove the only clip the search shows: that clip goes, the hidden ones stay.
    await searchClips(app, 'bravo')
    await app.clickInCard(bravo, 'Move clip to Recycle Bin')
    await searchClips(app, '')
    await app.seeText('Active Queue (2)')
    let page = await queueTexts(app)
    assert.ok(page.includes(alpha) && page.includes(charlie), 'alpha and charlie are still queued')

    // Changing the search clears a selection, so it cannot reach clips that are no longer shown.
    await searchClips(app, 'alpha')
    await app.clickButton('Select All')
    await app.seeText('1 clip selected')
    await searchClips(app, 'clip')
    await app.step('the selection is cleared', async () => {
      assert.equal(await app.run(`return !!document.querySelector('button[title="Delete all selected clips"]')`), false)
    })

    // Select All under a search selects only the clips shown, so Delete All leaves the hidden one.
    await searchClips(app, 'alpha')
    await app.clickButton('Select All')
    await app.seeText('1 clip selected')
    await app.clickCss('button[title="Delete all selected clips"]')
    await searchClips(app, '')
    await app.seeText('Active Queue (1)')
    page = await queueTexts(app)
    assert.ok(page.includes(charlie) && !page.includes(alpha), 'only charlie is left')
  } finally {
    await app.quit()
  }
})

test('W-34 Write in the Scratchpad and keep it after a restart', async () => {
  resetData()
  const text = `Outline: intro, findings, next steps ${Date.now()}`
  let app = await launch()
  try {
    await app.go('Clip queue')
    await app.clickButton('Scratchpad')
    await app.fill(SCRATCHPAD, text)
    await sleep(2000) // the Scratchpad saves shortly after typing stops
  } finally {
    await app.quit()
  }
  app = await launch()
  try {
    await app.go('Clip queue')
    await app.clickButton('Scratchpad')
    await app.seeValue(SCRATCHPAD, text)
  } finally {
    await app.quit()
  }
})

test('W-35 Clean up a clip (trim, strip HTML, change case)', async () => {
  resetData()
  const n = Date.now()
  const app = await launch()
  try {
    await openEmptyQueue(app)
    await addClip(app, `<p><b>quarterly</b> report ${n}</p>`)
    await app.clickInCard(`report ${n}`, 'Remove HTML and XML tags')
    await app.seeText(`quarterly report ${n}`)
    await app.noText('<b>')
    await app.clickInCard(`report ${n}`, 'Capitalize each word')
    await app.seeText(`Quarterly Report ${n}`)
    await app.clickInCard(`Report ${n}`, 'Invert lowercase / uppercase letters')
    await app.seeText(`qUARTERLY rEPORT ${n}`)
  } finally {
    await app.quit()
  }
})

test('W-36 Export the queue as JSON or text and import it', async () => {
  resetData()
  const one = `Exported clip one ${Date.now()}`, two = `Exported clip two ${Date.now()}`
  const json = join(tmpdir(), `queue-${Date.now()}.json`), txt = join(tmpdir(), `queue-${Date.now()}.txt`)
  const app = await launch()
  try {
    await openEmptyQueue(app)
    await addClip(app, one)
    await addClip(app, two)
    for (const [label, file, done] of [['Export JSON', json, 'Queue exported as JSON'], ['Export TXT', txt, 'Queue exported as text']]) {
      await answerDialog('Save', () => app.clickButton(label), file)
      await app.seeText(done)
      await app.step(`${file} written`, async () => {
        for (let i = 0; i < 25 && !existsSync(file); i++) await sleep(200)
        assert.ok(existsSync(file), `${file} was written`)
      })
    }

    for (const file of [json, txt]) {
      await openEmptyQueue(app)
      await app.clickButton('Import clips')
      await app.fill('textarea[placeholder="Paste JSON or text items here..."]', readFileSync(file, 'utf8'))
      await app.clickButton('Import Clips')
      await app.seeText('Active Queue (2)')
      await app.seeText(one)
      await app.seeText(two)
    }
  } finally {
    await app.quit()
  }
})

test('W-118 Add what is on the clipboard to the queue, never a secret', async () => {
  resetData()
  const app = await launch()
  try {
    await openEmptyQueue(app)
    const text = `gh pr create --fill ${Date.now()}`
    writeClipboard(text)
    await app.clickButton('Add clipboard')
    await app.seeText('Active Queue (1)')
    await app.seeText(text)

    writeClipboard('AKIAIOSFODNN7EXAMPLE')
    await app.clickButton('Add clipboard')
    await app.seeText('Clipboard was empty or contained a shielded secret')
    await app.seeText('Active Queue (1)')
  } finally {
    await app.quit()
  }
})
