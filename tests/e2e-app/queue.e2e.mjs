// Clip queue workflows, driven on the real app with the real X clipboard.
// Test names start with the workflow ID from docs/workflows.md.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { answerDialog, launch, openAgain, pressKeys, readClipboard, resetData, startDriver, stopDriver, writeClipboard } from './app.mjs'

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
    await answerDialog('OK', () => app.clickButton('Clear'))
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
    await app.clickInCard(text, 'Move to the Recycle Bin')
    await app.seeText('Active Queue (0)')
    await app.clickButton('Recycle Bin')
    await app.clickInCard(text, 'Restore')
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
    await app.clickInCard(bravo, 'Move to the Recycle Bin')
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
      assert.equal(await app.run(`return [...document.querySelectorAll('button')].some(b => b.innerText.trim() === 'Delete All')`), false)
    })

    // Select All under a search selects only the clips shown, so Delete All leaves the hidden one.
    await searchClips(app, 'alpha')
    await app.clickButton('Select All')
    await app.seeText('1 clip selected')
    await app.clickButton('Delete All')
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
    await app.clickInCard(`report ${n}`, 'Strip HTML')
    await app.seeText(`quarterly report ${n}`)
    await app.noText('<b>')
    await app.clickInCard(`report ${n}`, 'Title Case')
    await app.seeText(`Quarterly Report ${n}`)
    await app.clickInCard(`Report ${n}`, 'Invert Case')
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

const DECK_SEARCH = 'input[aria-label="Search prompts"]'

/** Opens the Deck, finds a prompt by its first words and copies it filled (Alt+Enter). */
async function useFromDeck(app, words) {
  const known = await app.windows()
  assert.equal(openAgain('--deck'), 0, 'promptpro --deck exits 0')
  await app.switchToNew(known)
  await app.fill(DECK_SEARCH, words)
  await app.seeText(words)
  await app.press(DECK_SEARCH, 'Enter', { altKey: true })
}

async function clipboardHolds(app, text) {
  await app.step(`the clipboard holds ${JSON.stringify(text)}`, async () => {
    for (let i = 0; i < 50 && readClipboard() !== text; i++) await sleep(200)
    assert.equal(readClipboard(), text)
  })
}

test('W-142 A prompt with two [POPCLIP] takes the next two clips, and only those leave the queue', async () => {
  resetData()
  const n = Date.now()
  const app = await launch()
  try {
    await app.clickButton('New')
    await app.fill('#prompt-main-textarea', `Compare ${n}: [POPCLIP] with {{popclip}}, copied: [CLIPBOARD]`)
    await app.clickCss('form button[type="submit"]')
    await app.seeText(`Compare ${n}`)
    await openEmptyQueue(app)
    for (const clip of ['one', 'two', 'three']) await addClip(app, `${clip} ${n}`)
    writeClipboard(`mine ${n}`)
    const [main] = await app.windows()
    await useFromDeck(app, `Compare ${n}`)
    await clipboardHolds(app, `Compare ${n}: one ${n} with two ${n}, copied: mine ${n}`)
    await app.switchTo(main)
    await app.seeText('Active Queue (1)')
    await seeNextToPaste(app, `three ${n}`)
  } finally {
    await app.quit()
  }
})

test('W-143 A prompt that needs more clips than the queue has is not used, and no clip is lost', async () => {
  resetData()
  const n = Date.now()
  const app = await launch()
  try {
    await app.clickButton('New')
    await app.fill('#prompt-main-textarea', `Compare ${n}: [POPCLIP] with [POPCLIP]`)
    await app.clickCss('form button[type="submit"]')
    await app.seeText(`Compare ${n}`)
    await openEmptyQueue(app)
    await addClip(app, `only ${n}`)
    writeClipboard(`mine ${n}`)
    const [main] = await app.windows()
    await useFromDeck(app, `Compare ${n}`)
    await app.seeText('This prompt takes 2 clips from the clip queue, which has 1.')
    assert.equal(readClipboard(), `mine ${n}`, 'nothing was copied')
    await app.switchTo(main)
    await app.seeText('Active Queue (1)')
    await seeNextToPaste(app, `only ${n}`)
  } finally {
    await app.quit()
  }
})

test('W-150 A prompt names clips by number: they go in, in paste order, and stay in the queue', async () => {
  resetData()
  const n = Date.now()
  const app = await launch()
  try {
    await app.clickButton('New')
    await app.fill('#prompt-main-textarea', `Compare ${n}: {{clip:2}} with [CLIPBOARD(1)], copied: {{clip:0}}`)
    await app.clickCss('form button[type="submit"]')
    await app.seeText(`Compare ${n}`)
    await openEmptyQueue(app)
    await addClip(app, `one ${n}`)
    writeClipboard(`mine ${n}`)
    const [main] = await app.windows()
    await useFromDeck(app, `Compare ${n}`)
    await app.seeText('This prompt uses clip 2 of the clip queue, which has 1.')
    assert.equal(readClipboard(), `mine ${n}`, 'nothing was copied')
    const deck = (await app.windows()).find(w => w !== main)
    await app.switchTo(main)
    await addClip(app, `two ${n}`)
    await app.switchTo(deck) // a refused prompt leaves the Deck open
    await app.press(DECK_SEARCH, 'Enter', { altKey: true })
    await clipboardHolds(app, `Compare ${n}: two ${n} with one ${n}, copied: mine ${n}`)
    await app.switchTo(main)
    await app.seeText('Active Queue (2)')
    await seeNextToPaste(app, `one ${n}`)
    const numbers = await app.run(`return [...document.querySelectorAll('span')].filter(s => /^(Next to paste|Position 2)$/.test(s.textContent)).map(s => s.textContent + ' ' + s.previousElementSibling.textContent).sort()`)
    assert.deepEqual(numbers, ['Next to paste 1', 'Position 2 2'], 'a card shows the number a prompt uses for its clip')
  } finally {
    await app.quit()
  }
})

const QUEUE_KEY = 'button[aria-label="Record add clipboard to the clip queue"]'

/** Records Ctrl+Alt+<letter> on the Settings page as the hotkey that adds the clipboard to the queue. */
async function setQueueKey(app, letter) {
  await app.clickCss(QUEUE_KEY)
  await app.seeText('Press a combo')
  await app.press(QUEUE_KEY, letter, { code: `Key${letter.toUpperCase()}`, ctrlKey: true, altKey: true })
  await app.seeText(`Ctrl+Alt+${letter.toUpperCase()}`)
  await sleep(1000) // the key grab takes effect a moment after it is set
}

/** Copies `text` and presses the hotkey, as a person does in another app. */
async function copyAndPress(app, text, letter) {
  writeClipboard(text)
  await app.step(`press Ctrl+Alt+${letter} with ${JSON.stringify(text)} on the clipboard`, async () => pressKeys('ctrl', 'alt', letter))
}

const queued = async app => (await app.ipc('get_clip_queue')).ok

async function queueHolds(app, clips) {
  await app.step(`the queue holds ${JSON.stringify(clips)}`, async () => {
    for (let i = 0; i < 50 && JSON.stringify(await queued(app)) !== JSON.stringify(clips); i++) await sleep(200)
    assert.deepEqual(await queued(app), clips)
  })
}

test('W-145 Add what is on the clipboard to the queue with a hotkey, never a secret, and use the clips in a prompt', async () => {
  resetData()
  const n = Date.now()
  const clips = ['error', 'function', 'test'].map(w => `${w} ${n}`)
  // Nothing shows notifications in this environment; the request to show one is still on the bus.
  let notices = ''
  const bus = spawn('dbus-monitor', ['--session', "interface='org.freedesktop.Notifications',member='Notify'"])
  bus.stdout.on('data', d => { notices += d })
  const noticed = (app, text) => app.step(`a notification says "${text}"`, async () => {
    for (let i = 0; i < 50 && !notices.includes(text); i++) await sleep(200)
    assert.ok(notices.includes(text), notices.slice(-1500))
  })
  const app = await launch()
  try {
    await app.clickButton('New')
    await app.fill('#prompt-main-textarea', `Explain ${n}: [POPCLIP] / [POPCLIP] / [POPCLIP]`)
    await app.clickCss('form button[type="submit"]')
    await app.seeText(`Explain ${n}`)
    await app.go('Settings')
    await setQueueKey(app, 'k')
    const [main, ...others] = await app.windows()
    assert.deepEqual(others, [])

    await copyAndPress(app, clips[0], 'k')
    await noticed(app, 'Added to the clip queue: 1 clip.')
    await copyAndPress(app, clips[1], 'k')
    await noticed(app, 'Added to the clip queue: 2 clips.')
    await copyAndPress(app, clips[2], 'k')
    await noticed(app, 'Added to the clip queue: 3 clips.')
    await queueHolds(app, clips)

    await copyAndPress(app, 'AKIAIOSFODNN7EXAMPLE', 'k')
    await noticed(app, 'Not added to the clip queue: it looks like a secret.')
    await queueHolds(app, clips)
    assert.ok(!notices.includes('AKIA') && !notices.includes(clips[0]), 'a notification never shows the clip')
    assert.deepEqual(await app.windows(), [main], 'the hotkey opens no window')

    await useFromDeck(app, `Explain ${n}`)
    await clipboardHolds(app, `Explain ${n}: ${clips.join(' / ')}`)
    await app.switchTo(main)
    await queueHolds(app, [])
  } finally {
    bus.kill()
    await app.quit()
  }
})

test('W-146 Change the clip queue hotkey, keep it after a restart, and switch it off', async () => {
  resetData()
  const n = Date.now()
  let app = await launch()
  try {
    await app.go('Settings')
    await setQueueKey(app, 'k')
    await setQueueKey(app, 'l')
    await copyAndPress(app, `old key ${n}`, 'k')
    await copyAndPress(app, `new key ${n}`, 'l')
    await queueHolds(app, [`new key ${n}`])
    await app.quit()

    app = await launch()
    await sleep(1000)
    await copyAndPress(app, `after a restart ${n}`, 'l')
    await queueHolds(app, [`after a restart ${n}`])
    await app.go('Settings')
    await app.seeText('Ctrl+Alt+L')
    await app.clickButton('Clear')
    await app.seeText('None — click to set')
    await sleep(1000)
    await copyAndPress(app, `switched off ${n}`, 'l')
    await sleep(3000)
    assert.deepEqual(await queued(app), [`after a restart ${n}`])
  } finally {
    await app.quit()
  }
})

test('W-147 Close the main window: the queue is kept, and the hotkey still adds to it', async () => {
  resetData()
  const n = Date.now()
  const app = await launch()
  try {
    await app.go('Settings')
    await setQueueKey(app, 'k')
    await copyAndPress(app, `before ${n}`, 'k')
    await queueHolds(app, [`before ${n}`])
    const [main] = await app.windows()
    assert.equal(openAgain('--deck'), 0) // PromptPro keeps running while the Command Deck's window exists
    const deck = await app.switchToNew([main])
    await app.switchTo(main)
    await app.closeWindow()
    await app.switchTo(deck)

    await copyAndPress(app, `after ${n}`, 'k')
    await queueHolds(app, [`before ${n}`, `after ${n}`])
    assert.equal(openAgain(), 0) // open PromptPro again, as from the applications menu
    await app.switchToNew([main, deck])
    await app.resize(1280, 820)
    await app.go('Clip queue')
    await app.seeText('Active Queue (2)')
  } finally {
    await app.quit()
  }
})
