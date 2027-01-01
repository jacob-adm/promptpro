// The side panel and picker workflows, written once and run on Linux (tests/e2e-app/extension.e2e.mjs)
// and macOS (tests/macos/sidepanel.macos.mjs). Each takes the opened extension, the address of a local
// page with one text box, and `seed`, which saves prompts into the library through the app's helper.
import assert from 'node:assert/strict'
import { boxHolds, cardWith, clipboardHolds, clipWith, focusBox, sleep, writeClipboard } from './chromium.mjs'

/** W-103 */
export async function copyAndInsertFromCard(browser, url, seed) {
  const ui = browser.ui
  const plain = `Plain prompt ${Date.now()}`
  const filled = `Dear {{name}}, from the card ${Date.now()}`
  const form = filled.slice(filled.indexOf('from')) // this run's card: the library may hold one of an earlier run
  await seed(browser, plain, filled)
  await ui.click('#btn-sync')
  await ui.until(`!!${cardWith(plain)} && !!${cardWith(form)}`, 'the seeded cards')
  const page = await browser.openTab(url)
  await focusBox(page)

  await ui.clickWithin(cardWith(plain), '.btn-inject')
  await boxHolds(page, plain)

  await focusBox(page)
  await ui.clickWithin(cardWith(form), '.btn-inject')
  await ui.until(`getComputedStyle(document.querySelector('#variable-modal')).display !== 'none'`, 'the variables form')
  await ui.type('.var-field', 'Ada')
  await ui.click('#var-modal-inject')
  await boxHolds(page, filled.replace('{{name}}', 'Ada'))

  await ui.clickWithin(cardWith(plain), '.btn-copy-card')
  await clipboardHolds(plain)
  await ui.clickWithin(cardWith(form), '.btn-copy-card')
  await ui.until(`getComputedStyle(document.querySelector('#variable-modal')).display !== 'none'`, 'the variables form for Copy')
  await ui.type('.var-field', 'Bo')
  await ui.key('Enter') // Enter in the field does what the form's main button does: Copy here
  await clipboardHolds(filled.replace('{{name}}', 'Bo'))

  // As in the Command Deck: a choice starts on its first option, and a blank with no default must be filled.
  const asks = `Tests for {{part}} in {{language:Python|Go}}, card ${Date.now()}`
  await seed(browser, asks)
  await ui.click('#btn-sync')
  await ui.until(`!!${cardWith(asks)}`, 'the card with a choice')
  await focusBox(page)
  await ui.clickWithin(cardWith(asks), '.btn-inject')
  await ui.until(`getComputedStyle(document.querySelector('#variable-modal')).display !== 'none'`, 'the variables form with a choice')
  await ui.click('#var-modal-inject')
  await sleep(500)
  assert.equal(await ui.value(`getComputedStyle(document.querySelector('#variable-modal')).display !== 'none' && document.activeElement.dataset.var`), 'part', 'an empty blank was let through')
  await ui.type('.var-field[data-var="part"]', 'login')
  await ui.click('#var-modal-inject')
  await boxHolds(page, asks.replace('{{part}}', 'login').replace('{{language:Python|Go}}', 'Python'))
}

/** W-104 */
export async function clipStream(browser, url) {
  const ui = browser.ui
  const count = () => ui.value(`document.querySelectorAll('.stream-card').length`)
  await ui.click('#mode-tab-stream')
  await ui.until(`document.querySelector('#btn-grab-clipboard').offsetParent !== null`, 'the stream view')
  // A new install starts with an empty stream: no sample clips, and a hint on how to add one.
  await ui.until(`document.querySelector('#stream-empty-state').offsetParent !== null`, 'the empty-stream hint')
  assert.equal(await count(), 0, 'the stream starts with clips the user never grabbed')
  assert.match(await ui.value(`document.querySelector('#stream-empty-state').innerText`), /Grab Clip/)

  const grab = async text => {
    const before = await count()
    writeClipboard(text)
    await clipboardHolds(text)
    await ui.click('#btn-grab-clipboard')
    try {
      await ui.until(`document.querySelectorAll('.stream-card').length === ${before + 1}`, `grabbing ${JSON.stringify(text)}`)
    } catch (e) {
      const seen = await browser.send({ action: 'GET_CLIPBOARD' })
      throw new Error(`${e.message}; the helper reads the clipboard as ${JSON.stringify(seen)}`)
    }
  }
  const says = text => ui.until(`[...document.querySelectorAll('.toast')].some(t => t.textContent === ${JSON.stringify(text)})`, `the message ${JSON.stringify(text)}`)
  writeClipboard('  ')
  await clipboardHolds('  ')
  await ui.click('#btn-grab-clipboard')
  await says('Clipboard is empty')
  // A secret on the clipboard is not grabbed, and the message says why: the helper withholds it.
  writeClipboard('ghp_1234567890abcdefghijklmnopqrstuv')
  await clipboardHolds('ghp_1234567890abcdefghijklmnopqrstuv')
  await ui.click('#btn-grab-clipboard')
  await says('Not added: the clipboard looks like it holds a secret')
  await sleep(1500)
  assert.equal(await count(), 0, 'a secret was grabbed into the stream')
  assert.ok(!(await ui.value(`document.body.innerText.includes('ghp_1234567890')`)), 'the secret is shown in the side panel')

  await grab('first clip')
  await grab('second clip')
  assert.match(await ui.value(`document.querySelector('.stream-card .stream-text-preview').textContent`), /second clip/, 'newest first')

  // Merge with new lines, then with commas, then into a JSON array.
  await ui.click('#btn-toggle-select-all')
  await ui.click('#btn-batch-newline')
  await ui.until(`document.querySelectorAll('.stream-card').length === 1 && !!${clipWith('second clip\nfirst clip')}`, 'a merged clip')
  await grab('third')
  await ui.click('#btn-toggle-select-all')
  await ui.click('#btn-batch-comma')
  await ui.until(`document.querySelectorAll('.stream-card').length === 1 && !!${clipWith('third, second clip')}`, 'a comma merge')
  await grab('fourth')
  await ui.click('#btn-toggle-select-all')
  await ui.click('#btn-batch-json')
  await ui.until(`document.querySelectorAll('.stream-card').length === 1`, 'a JSON merge')
  const json = JSON.parse(await ui.value(`document.querySelector('.stream-card .stream-text-preview').textContent`))
  assert.deepEqual(json, ['fourth', 'third, second clip\nfirst clip'])

  // Clean one selected clip; Cancel clears a selection.
  await grab('  spaced\n\n\n\nout  ')
  await ui.clickWithin(clipWith('spaced'), '.stream-checkbox')
  await ui.click('#btn-batch-cleanse')
  await ui.until(`!!${clipWith('spaced')} && ${clipWith('spaced')}.querySelector('.stream-text-preview').textContent === ${JSON.stringify('spaced\n\nout')}`, 'the cleaned clip')
  await ui.click('#btn-toggle-select-all')
  await ui.click('#btn-batch-cancel')
  await ui.until(`document.querySelectorAll('.stream-card.selected').length === 0`, 'Cancel to clear the selection')

  // A card's Copy, Insert and Delete.
  await ui.clickWithin(clipWith('spaced'), '.btn-copy-card')
  await clipboardHolds('spaced\n\nout')
  const page = await browser.openTab(url)
  await focusBox(page)
  await ui.clickWithin(clipWith('spaced'), '.btn-inject')
  await boxHolds(page, 'spaced\n\nout')
  await ui.clickWithin(clipWith('spaced'), '.btn-card-del')
  await ui.until(`!${clipWith('spaced')}`, 'the deleted clip to go')

  // Pop inserts the newest clip and removes it; batch Delete and Purge empty the stream.
  await grab('pop me')
  await focusBox(page)
  await ui.click('#btn-pop-stream')
  await boxHolds(page, 'pop me')
  await ui.until(`!${clipWith('pop me')}`, 'the popped clip to leave the stream')
  await grab('delete me')
  await ui.click('#btn-toggle-select-all')
  await ui.click('#btn-batch-delete')
  await ui.until(`document.querySelectorAll('.stream-card').length === 0`, 'batch Delete')
  await grab('purge me')
  await ui.click('#btn-purge-stream')
  await ui.until(`document.querySelectorAll('.stream-card').length === 0`, 'Purge')
}

/** W-105 */
export async function commandBar(browser, url, seed) {
  const ui = browser.ui
  const text = `Run from the command bar ${Date.now()}`
  await seed(browser, text)
  await ui.click('#btn-sync')
  await ui.until(`!!${cardWith(text)}`, 'the seeded card')
  const page = await browser.openTab(url)
  await focusBox(page)

  await ui.click('#btn-omnibar')
  await ui.until(`getComputedStyle(document.querySelector('#omnibar-modal')).display !== 'none'`, 'the command bar')
  await ui.click('#omnibar-esc-btn')
  await ui.until(`getComputedStyle(document.querySelector('#omnibar-modal')).display === 'none'`, 'Esc to close it')
  await ui.click('#btn-omnibar')
  await ui.type('#omnibar-input', 'Run from the command bar')
  await ui.until(`document.querySelector('#omnibar-modal').innerText.includes(${JSON.stringify(text)})`, 'the prompt in the results')
  await ui.key('Enter')
  await boxHolds(page, text)

  // The view tabs and the sound switch.
  await ui.click('#mode-tab-stream')
  await ui.until(`document.querySelector('#mode-tab-stream').classList.contains('active')`, 'the stream tab')
  await ui.click('#mode-tab-prompts')
  await ui.until(`document.querySelector('#mode-tab-prompts').classList.contains('active') && !!${cardWith(text)}`, 'the prompts tab')
  const muted = () => ui.value(`localStorage.getItem('promptpro_sound_muted')`)
  const before = await muted()
  await ui.click('#btn-sound-toggle')
  await ui.until(`localStorage.getItem('promptpro_sound_muted') !== ${JSON.stringify(before)}`, 'the sound switch')
}

/** W-106 */
/** True when the picker's list view has its parts one above the other and the list as wide as the picker. */
export const PICKER_STACKED = `(() => {
  const box = s => document.querySelector(s).getBoundingClientRect()
  const [head, cats, list, foot, all] = ['.promptpro-header', '.promptpro-categories', '.promptpro-list', '.promptpro-footer', '.promptpro-palette'].map(box)
  return head.bottom <= cats.top + 1 && cats.bottom <= list.top + 1 && list.bottom <= foot.top + 1 && list.width >= all.width - 4
})()`

export async function pickerByKeyboard(browser, url, seed) {
  const wanted = `Keyboard choice ${Date.now()}`
  await seed(browser, `Another prompt ${Date.now()}`, wanted)
  const page = await browser.openTab(url)
  await focusBox(page)
  const worker = await browser.worker()
  try {
    await worker.value(`chrome.tabs.query({ active: true, lastFocusedWindow: true }).then(([t]) => onContextMenuClicked({ menuItemId: 'promptpro_open_picker' }, t))`)
  } finally {
    worker.close()
  }
  const picker = await browser.pickerFrame()
  try {
    for (let i = 0; i < 40 && !(await picker.value(`document.querySelectorAll('.promptpro-item').length >= 2`)); i++) await sleep(250)
    assert.ok(await picker.value(PICKER_STACKED), 'the picker lays out its search, list and key hints side by side')
    await picker.value(`document.querySelector('.promptpro-search-input').focus()`)
    // The whole text, stamp included: a library shared with earlier runs of this flow holds other "Keyboard choice" prompts.
    await picker.call('Input.insertText', { text: wanted })
    for (let i = 0; i < 20 && (await picker.value(`document.querySelectorAll('.promptpro-item').length`)) !== 1; i++) await sleep(250)
    assert.equal(await picker.value(`document.querySelectorAll('.promptpro-item').length`), 1, 'search did not narrow the list')
    for (const type of ['keyDown', 'keyUp']) {
      await picker.call('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
    }
  } finally {
    picker.close()
  }
  await boxHolds(page, wanted)
}

/** Opens the picker on the focused page, finds the one prompt matching `query` and presses Enter. */
async function pickOnly(browser, query) {
  const worker = await browser.worker()
  try {
    await worker.value(`chrome.tabs.query({ active: true, lastFocusedWindow: true }).then(([t]) => onContextMenuClicked({ menuItemId: 'promptpro_open_picker' }, t))`)
  } finally {
    worker.close()
  }
  const picker = await browser.pickerFrame()
  for (let i = 0; i < 40 && !(await picker.value(`document.querySelectorAll('.promptpro-item').length >= 1`)); i++) await sleep(250)
  await picker.value(`document.querySelector('.promptpro-search-input').focus()`)
  await picker.call('Input.insertText', { text: query })
  for (let i = 0; i < 20 && (await picker.value(`document.querySelectorAll('.promptpro-item').length`)) !== 1; i++) await sleep(250)
  for (const type of ['keyDown', 'keyUp']) {
    await picker.call('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
  }
  return picker
}

/** W-106: the picker's form starts a choice on its first option and inserts nothing while a blank with no default is empty. */
export async function pickerBlanks(browser, url, seed) {
  const text = `Picker blanks ${Date.now()}: test {{part}} in {{language:Python|Go}}`
  await seed(browser, text)
  const page = await browser.openTab(url)
  await focusBox(page)
  const picker = await pickOnly(browser, 'Picker blanks')
  const enter = async () => {
    for (const type of ['keyDown', 'keyUp']) {
      await picker.call('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
    }
  }
  const field = name => `document.querySelector('.promptpro-vars-form input[data-var="${name}"]')`
  try {
    for (let i = 0; i < 40 && !(await picker.value(`!!${field('part')}`)); i++) await sleep(250)
    assert.equal(await picker.value(`${field('language')}.value`), 'Python', 'the choice does not start on its first option')
    await picker.value(`${field('language')}.focus()`)
    await enter()
    await sleep(500)
    assert.equal(await page.value(`document.querySelector('#box').value`), '', 'inserted with an empty blank')
    assert.equal(await picker.value(`document.activeElement.dataset.var`), 'part', 'the empty blank is not pointed out')
    await picker.call('Input.insertText', { text: 'login' })
    await enter()
  } finally {
    picker.close()
  }
  await boxHolds(page, text.replace('{{part}}', 'login').replace('{{language:Python|Go}}', 'Python'))
}

const waitForDialog = async picker => {
  for (let i = 0; i < 40 && !(await picker.value(`!!document.querySelector('[role=alertdialog]')`)); i++) await sleep(250)
}

/** W-113: a prompt with hidden characters asks before the picker inserts it, and Strip and insert drops them. */
export async function pickerHiddenChars(browser, url, seed) {
  const visible = `Hidden choice ${Date.now()}`
  const zwsp = String.fromCodePoint(0x200B), tagA = String.fromCodePoint(0xE0041)
  await seed(browser, `${visible}${zwsp} end${tagA}`)
  const page = await browser.openTab(url)
  await focusBox(page)
  const picker = await pickOnly(browser, 'Hidden choice')
  try {
    await waitForDialog(picker)
    assert.equal(await picker.value(`document.querySelector('[role=alertdialog] pre')?.textContent`),
      `${visible}⟦U+200B⟧ end⟦U+E0041⟧`, 'the picker did not show the hidden characters before inserting')
    assert.equal(await page.value(`document.querySelector('#box').value`), '', 'inserted before the person chose')
    await picker.value(`document.querySelector('[role=alertdialog] button[data-choice=strip]').click()`)
  } finally {
    picker.close()
  }
  await boxHolds(page, `${visible} end`)
}

/** W-116: Always strip on one site stops the question there, and the side panel's Remove brings it back. */
export async function pickerAlwaysStrip(browser, url, seed) {
  const visible = `Always strip ${Date.now()}`
  const zwsp = String.fromCodePoint(0x200B), rlo = String.fromCodePoint(0x202E)
  await seed(browser, `${visible}${zwsp} end${rlo}`)
  const site = new URL(url).hostname
  const page = await browser.openTab(url)
  await focusBox(page)
  let picker = await pickOnly(browser, 'Always strip')
  try {
    await waitForDialog(picker)
    await picker.value(`document.querySelector('[role=alertdialog] input[type=checkbox]').click()`)
    await picker.value(`document.querySelector('[role=alertdialog] button[data-choice=strip]').click()`)
  } finally {
    picker.close()
  }
  await boxHolds(page, `${visible} end`)

  // The second time on the same site nothing is asked: the clean text goes straight in.
  await page.value(`document.querySelector('#box').value = ''`)
  await focusBox(page)
  picker = await pickOnly(browser, 'Always strip')
  picker.close()
  await boxHolds(page, `${visible} end`)

  // The side panel lists the site; Remove brings the question back.
  const ui = browser.ui
  const listed = `[...document.querySelectorAll('#strip-sites li span')].map(s => s.textContent)`
  await ui.front()
  await ui.click('#btn-blocked-sites')
  await ui.until(`${listed}.includes(${JSON.stringify(site)})`, `${site} in the always-strip list`)
  await ui.click(`#strip-sites button[aria-label="Ask again on ${site}"]`)
  await ui.until(`${listed}.length === 0 && !document.querySelector('#strip-sites-empty').hidden`, 'the always-strip list emptied')
  await ui.key('Escape')

  await page.call('Page.bringToFront') // back to the page, as a person clicks into it again
  await page.value(`document.querySelector('#box').value = ''`)
  await focusBox(page)
  picker = await pickOnly(browser, 'Always strip')
  try {
    await waitForDialog(picker)
    assert.ok(await picker.value(`!!document.querySelector('[role=alertdialog]')`), 'not asked again after Remove')
    assert.equal(await page.value(`document.querySelector('#box').value`), '', 'inserted before the person chose')
    await picker.value(`document.querySelector('[role=alertdialog] button[data-choice=cancel]').click()`)
  } finally {
    picker.close()
  }
}

/** W-108: `open` starts the extension on a profile with no helper registered, the same profile each time. */
export async function withoutTheApp(open, url) {
  let browser = await open()
  const text = `Local prompt ${Date.now()}`
  const edited = `${text} edited`
  const localList = async () => {
    const reply = await browser.send({ action: 'LIST_PROMPTS' })
    assert.equal(reply.isNative, false, 'a helper answered, but none is registered')
    return reply.prompts
  }
  try {
    const ui = browser.ui
    await ui.until(`document.querySelector('#daemon-status .status-label').textContent === 'Browser Local'`, 'the Browser Local status')

    await ui.click('#btn-new-prompt')
    await ui.until(`getComputedStyle(document.querySelector('#edit-modal')).display !== 'none'`, 'the New Prompt form')
    await ui.type('#edit-prompt-text', text)
    await ui.type('#edit-prompt-category', 'Writing')
    await ui.click('#edit-modal-save')
    await ui.until(`!!${cardWith(text)}`, 'the new card')

    // Edit changes the prompt; it does not add a copy next to it.
    await ui.clickWithin(cardWith(text), '[title="Edit Prompt"]')
    await ui.until(`document.querySelector('#edit-prompt-text').value === ${JSON.stringify(text)}`, 'the Edit form')
    await ui.type('#edit-prompt-text', edited)
    await ui.click('#edit-modal-save')
    await ui.until(`document.body.innerText.includes(${JSON.stringify(edited)})`, 'the edited card')
    const mine = (await localList()).filter(p => p.text.startsWith(text))
    assert.deepEqual(mine.map(p => [p.text, p.category]), [[edited, 'Writing']], 'editing added a copy or lost the change')

    await ui.clickWithin(cardWith(edited), '.star-btn')
    await ui.until(`${cardWith(edited)}?.classList.contains('is-favorite')`, 'the star')
    // The card takes its new place at once and the list then rests, also with the pointer on it: a list that still
    // moves puts another card under the next click.
    const place = `[...document.querySelectorAll('.prompt-card')].indexOf(${cardWith(edited)})`
    const starred = await ui.value(place)
    const redraws = await ui.value(`new Promise(r => { let n = 0; const o = new MutationObserver(() => n++); o.observe(document.querySelector('#prompts-list'), { childList: true }); setTimeout(() => { o.disconnect(); r(n) }, 1000) })`)
    assert.ok(redraws <= 3, `the list was drawn again ${redraws} times in a second with nothing changed`)
    await ui.click('#btn-sync')
    await ui.until(`document.querySelector('#toast-container').innerText.includes('Synchronized')`, 'the message of Sync')
    assert.equal(await ui.value(place), starred, 'the starred card moved when the list was loaded again')
    // Two quick clicks undo each other, and the card shows what is stored.
    await ui.value(`(star => { star.click(); star.click() })(${cardWith(edited)}.querySelector('.star-btn'))`)
    await sleep(500)
    assert.deepEqual([(await localList()).find(p => p.text === edited).is_favorite, await ui.value(`${cardWith(edited)}.classList.contains('is-favorite')`)], [true, true], 'the stored star and the one shown after two quick clicks')

    // Insert into a page, resolved without the helper.
    const page = await browser.openTab(url)
    await focusBox(page)
    // A right click opens the browser's menu, and the page may never hear of the release: the list still loads.
    const star = `${cardWith(edited)}.querySelector('.star-btn').click()`
    const press = `document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`
    await ui.value(`${press}, document.body.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })), ${star}`)
    await ui.until(`!${cardWith(edited)}.classList.contains('is-favorite')`, 'the list after a right click')
    await ui.value(star)
    await ui.until(`${cardWith(edited)}.classList.contains('is-favorite')`, 'the star again')
    // A list that waited for a lost release waits for the next press too.
    await ui.value(`${press}, ${star}, ${star}`)
    await sleep(300)
    // The list loads again after a star while the button is held down: the click counts.
    await ui.value(`(star => addEventListener('pointerdown', () => setTimeout(() => { star.click(); star.click() }, 200), { once: true }))(${cardWith(edited)}.querySelector('.star-btn'))`)
    await ui.clickWithin(cardWith(edited), '.btn-inject', 1500)
    await boxHolds(page, edited)

    // Grab reads the browser's clipboard, and still never keeps a secret.
    await ui.front()
    await ui.click('#mode-tab-stream')
    await ui.until(`document.querySelector('#btn-grab-clipboard').offsetParent !== null`, 'the stream view')
    const clips = () => ui.value(`document.querySelectorAll('.stream-card').length`)
    writeClipboard('ghp_1234567890abcdefghijklmnopqrstuv')
    await clipboardHolds('ghp_1234567890abcdefghijklmnopqrstuv')
    await ui.click('#btn-grab-clipboard')
    await sleep(1500)
    assert.equal(await clips(), 0, 'a secret was grabbed into the stream')
    writeClipboard('a local clip')
    await clipboardHolds('a local clip')
    await ui.click('#btn-grab-clipboard')
    try {
      await ui.until(`!!${clipWith('a local clip')}`, 'the grabbed clip')
    } catch (e) {
      const read = await ui.value(`Promise.race([navigator.clipboard.readText().then(t => 'read ' + JSON.stringify(t), e => 'refused: ' + e.message), new Promise(r => setTimeout(() => r('no answer in 3 s'), 3000))])`)
      throw new Error(`${e.message}; the side panel's clipboard read: ${read}`)
    }
  } finally {
    await browser.close()
  }

  // After a browser restart everything is still there, from the extension's storage.
  browser = await open()
  try {
    const kept = (await localList()).find(p => p.text === edited)
    assert.ok(kept, 'the prompt was lost on restart')
    assert.equal(kept.is_favorite, true, 'the favourite was lost on restart')
    await browser.ui.click('#mode-tab-stream')
    await browser.ui.until(`!!${clipWith('a local clip')}`, 'the grabbed clip after restart')

    // Delete removes it.
    await browser.ui.click('#mode-tab-prompts')
    await browser.ui.until(`!!${cardWith(edited)}`, 'the card after restart')
    await browser.ui.clickWithin(cardWith(edited), '[title="Delete Prompt"]')
    await browser.ui.click('#delete-modal-confirm')
    await browser.ui.until(`!${cardWith(edited)}`, 'the card to go')
    await browser.ui.until(`document.querySelector('#toast-container').innerText.includes('Deleted in this browser.')`, 'the message that the app was not reached')
    assert.ok(!(await localList()).some(p => p.text === edited), 'still stored after delete')
  } finally {
    await browser.close()
  }
}

/** The text of the page's PromptPro toast, read through DevTools, which sees into its closed shadow root. */
async function toastOn(page) {
  const { root } = (await page.call('DOM.getDocument', { depth: -1, pierce: true })).result
  const texts = []
  const walk = node => {
    if (node.nodeType === 3) texts.push(node.nodeValue)
    for (const child of [...(node.children ?? []), ...(node.shadowRoots ?? [])]) walk(child)
  }
  walk(root)
  return texts.join(' ')
}

/**
 * Runs the right-click Save Selection item's own function as if `text` was selected on `address`, in the
 * active tab (so its toast shows there), and reports whether it reached the library and the clip stream.
 */
function selectionSaver(browser, worker) {
  const save = async (text, address) => {
    const [tab] = await worker.value(`chrome.tabs.query({ active: true, lastFocusedWindow: true })`)
    // What Chromium passes when "PromptPro: Save Selection as Prompt" is chosen on that address.
    await worker.value(`onContextMenuClicked({ menuItemId: 'promptpro_save_selection', selectionText: ${JSON.stringify(text)} }, { id: ${tab.id}, url: ${JSON.stringify(address)} })`)
    const prompts = (await browser.send({ action: 'LIST_PROMPTS' })).prompts
    const clips = (await worker.value(`chrome.storage.local.get('clip_queue')`)).clip_queue ?? []
    return { prompt: prompts.some(p => p.text === text), clip: clips.includes(text) }
  }
  return save
}

/** W-109 */
export async function blockedSite(browser, url) {
  const page = await browser.openTab(url)
  const worker = await browser.worker()
  const save = selectionSaver(browser, worker)
  try {
    const account = `Account 4417 ${Date.now()}`
    const saved = await save(account, 'https://secure.chase.com/web/auth/dashboard')
    let toast = ''
    for (let i = 0; i < 20 && !toast.includes('not saved'); i++) { await sleep(250); toast = await toastOn(page) }
    assert.deepEqual(saved, { prompt: false, clip: false }, 'a selection on a bank site was saved')
    assert.match(toast, /not saved.*secure\.chase\.com, a password manager, bank or sign-in site/, `the page did not say why; it shows: ${toast}`)

    // The same selection anywhere else is saved, so the check above is about the site.
    const article = `Article note ${Date.now()}`
    assert.deepEqual(await save(article, 'https://example.com/article'), { prompt: true, clip: true }, 'a selection on an ordinary site was not saved')
  } finally {
    worker.close()
  }
}

/** W-110 */
export async function ownBlockedSites(browser, url) {
  const ui = browser.ui
  const page = await browser.openTab(url)
  const worker = await browser.worker()
  const save = selectionSaver(browser, worker)
  const open = `getComputedStyle(document.querySelector('#sites-modal')).display !== 'none'`
  const mine = () => ui.value(`[...document.querySelectorAll('#sites-mine li span')].map(s => s.textContent)`)
  try {
    await ui.front()
    await ui.click('#btn-blocked-sites')
    await ui.until(open, 'the Blocked sites dialog')
    await ui.until(`document.querySelector('#sites-builtin').textContent.includes('chase.com')`, 'the built-in sites')
    await ui.until(`!document.querySelector('#sites-mine-empty').hidden`, '"None yet." for your sites')

    // Text that is not a site is refused, and the dialog says why.
    await ui.type('#sites-input', 'my bank')
    await ui.click('#sites-add')
    await ui.until(`!document.querySelector('#sites-error').hidden && document.querySelector('#sites-error').textContent.includes('not a site address')`, 'the refusal')
    assert.deepEqual(await mine(), [], 'text that is not a site was added')

    // A full address is kept as its site, and covers the site's subdomains.
    await ui.type('#sites-input', 'https://www.mybank.example/login?next=home')
    await ui.click('#sites-add')
    await ui.until(`[...document.querySelectorAll('#sites-mine li span')].some(s => s.textContent === 'mybank.example')`, 'mybank.example in your sites')
    assert.deepEqual(await mine(), ['mybank.example'])
    await ui.until(`document.querySelector('#sites-error').hidden && document.querySelector('#sites-mine-empty').hidden`, 'the refusal and "None yet." cleared')
    const blocked = `Payroll 0091 ${Date.now()}`
    await page.call('Page.bringToFront') // the message shows on the active tab
    assert.deepEqual(await save(blocked, 'https://secure.mybank.example/payroll'), { prompt: false, clip: false }, 'a selection on your own blocked site was saved')
    // The page says the person blocked the site, not that it is a bank.
    let toast = ''
    for (let i = 0; i < 20 && !toast.includes('not saved'); i++) { await sleep(250); toast = await toastOn(page) }
    assert.match(toast, /not saved: secure\.mybank\.example is on your list of blocked sites/, `the page did not say it is your own block; it shows: ${toast}`)
    await ui.front()

    // Kept after the dialog is closed and opened again.
    await ui.key('Escape')
    await ui.until(`!(${open})`, 'Esc to close the dialog')
    await ui.click('#btn-blocked-sites')
    await ui.until(`[...document.querySelectorAll('#sites-mine li span')].some(s => s.textContent === 'mybank.example')`, 'mybank.example after reopening')

    // Removed, the site saves again.
    await ui.click('[aria-label="Remove mybank.example"]')
    await ui.until(`!document.querySelector('#sites-mine-empty').hidden`, 'the site to leave your list')
    assert.deepEqual(await mine(), [])
    const allowed = `Payroll 0092 ${Date.now()}`
    assert.deepEqual(await save(allowed, 'https://secure.mybank.example/payroll'), { prompt: true, clip: true }, 'a removed site still blocks')
  } finally {
    worker.close()
  }
}

/** W-120 */
export async function panelFollowsSaves(browser, url, seed) {
  const ui = browser.ui
  await ui.front()
  await browser.openTab(url) // the page is in front; the panel stays open beside it
  const worker = await browser.worker()
  const save = selectionSaver(browser, worker)
  try {
    // Save Selection runs in the background worker, not the panel: the panel is told to reload.
    const picked = `Selected on a page ${Date.now()}`
    assert.deepEqual(await save(picked, 'https://example.com/article'), { prompt: true, clip: true })
    await ui.until(`!!${cardWith(picked)}`, 'the saved selection in the open side panel, without pressing refresh')

    // A prompt saved by the desktop app shows when the person comes back to the panel.
    const fromApp = `Saved in the app ${Date.now()}`
    await seed(browser, fromApp)
    await ui.front()
    await ui.until(`!!${cardWith(fromApp)}`, "the app's prompt in the side panel, without pressing refresh")

    // Saved from a terminal beside the browser: the panel stays visible, and looks when the pointer comes to it.
    const fromTerminal = `Saved from a terminal ${Date.now()}`
    await seed(browser, fromTerminal)
    await sleep(500)
    assert.equal(await ui.value('document.visibilityState'), 'visible')
    await ui.enter()
    await ui.until(`!!${cardWith(fromTerminal)}`, "the terminal's prompt in the side panel, without pressing refresh")

    // A star counts as an edit in the library, which lists the last edited first: the card goes to its place at once
    // and not in a second move. So every order the list takes with the new star in it is the same one.
    const starred = async (text, on) => {
      await sleep(1100) // the library's time of an edit counts whole seconds
      await ui.clickWithin(cardWith(text), '.star-btn')
      await ui.until(`${cardWith(text)}?.classList.contains('is-favorite') === ${on}`, 'the star')
    }
    await starred(fromTerminal, true)
    await ui.value(`{ window.orders = []; window.watchOrder = new MutationObserver(() => { if (${cardWith(picked)}?.classList.contains('is-favorite')) orders.push([...document.querySelectorAll('.prompt-card')].map(c => c.dataset.id).join()) }); watchOrder.observe(document.querySelector('#prompts-list'), { childList: true }) }`)
    await starred(picked, true)
    await ui.leave()
    await ui.enter()
    await sleep(700)
    const orders = await ui.value('watchOrder.disconnect(), [...new Set(orders)].length')
    assert.equal(orders, 1, 'the cards moved again after the star')
    // The command bar lists favourites first too, before a prompt edited later.
    await sleep(1100)
    const later = `Edited after the favourites ${Date.now()}`
    await seed(browser, later)
    await ui.click('#btn-sync')
    await ui.until(`!!${cardWith(later)}`, 'the prompt saved last')
    await ui.click('#btn-omnibar')
    const top = await ui.value(`[...document.querySelectorAll('.omnibar-item')].filter(r => !r.querySelector('.chord-num')).slice(0, 2).map(r => r.innerText)`)
    assert.ok(top[0].includes(picked) && top[1].includes(fromTerminal), `the favourites are not first in the command bar: ${JSON.stringify(top)}`)
    await ui.click('#omnibar-esc-btn')
    await starred(fromTerminal, false)
    await starred(picked, false)

    // A category or a search narrows what is shown, not what the panel knows: the list reloads with each save.
    const total = await ui.value(`+document.getElementById('count-all').textContent`)
    const pick = name => ui.value(`document.querySelector('.cat-pill[data-category="${name}"]').click()`)
    const look = text => ui.value(`(box => { box.value = ${JSON.stringify(text)}; box.oninput() })(document.getElementById('search-input'))`)
    await pick('Saved')
    const inCategory = `Saved with a category selected ${Date.now()}`
    await save(inCategory, 'https://example.com/article')
    await ui.until(`!!${cardWith(inCategory)} && +document.getElementById('count-all').textContent === ${total + 1}`, 'the new prompt, and the count of the whole library')
    await pick('All')
    await look('no prompt has this text')
    const inSearch = `Saved during a search ${Date.now()}`
    await save(inSearch, 'https://example.com/article')
    await ui.until(`+document.getElementById('count-all').textContent === ${total + 2}`, 'the count of the whole library during a search')
    await look('')
    await ui.until(`!!${cardWith(inSearch)} && document.querySelectorAll('#prompts-list > *').length === ${total + 2}`, 'every prompt after the search is cleared')

    // The list reloads while a button on a card is held down: the click counts, and the new prompt shows after it.
    const page = await browser.openTab(url)
    await focusBox(page)
    const second = `Saved during a click ${Date.now()}`
    await ui.leave()
    await seed(browser, second)
    await ui.clickWithin(cardWith(fromTerminal), '.btn-inject', 1500)
    await boxHolds(page, fromTerminal)
    await ui.until(`!!${cardWith(second)}`, 'the prompt saved during the click')
  } finally {
    worker.close()
  }
}
