// Chrome extension workflows, driven on the real app.
// Test names start with the workflow ID from docs/workflows.md.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { accessSync, constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import { launch, resetData, startDriver, stopDriver } from './app.mjs'
import { cardWith, devtools, EXTENSION_ID, openExtension, sleep, withPage } from './chromium.mjs'
import { blockedSite, clipStream, ownBlockedSites, panelFollowsSaves, commandBar, copyAndInsertFromCard, pickerAlwaysStrip, pickerBlanks, pickerByKeyboard, pickerHiddenChars, PICKER_STACKED, withoutTheApp } from './extensionFlows.mjs'

before(startDriver)
after(stopDriver)

test('W-91 Register the helper the Chrome extension uses when PromptPro starts', async () => {
  resetData()
  const chrome = join(homedir(), '.config/google-chrome')
  const manifest = join(chrome, 'NativeMessagingHosts/com.promptpro.host.json')
  rmSync(chrome, { recursive: true, force: true })
  mkdirSync(chrome, { recursive: true })
  const app = await launch()
  try {
    const deadline = Date.now() + 15000
    let m
    while (!m && Date.now() < deadline) {
      try { m = JSON.parse(readFileSync(manifest, 'utf8')) } catch { await new Promise(r => setTimeout(r, 250)) }
    }
    assert.ok(m, `no manifest at ${manifest}`)
    assert.equal(m.name, 'com.promptpro.host')
    assert.deepEqual(m.allowed_origins, [`chrome-extension://${EXTENSION_ID}/`])
    accessSync(m.path, constants.X_OK)
    assert.match(m.path, /promptpro-host$/)
  } finally {
    await app.quit()
    rmSync(chrome, { recursive: true, force: true })
  }
})

const BIN = resolve(process.env.PROMPTPRO_BIN ?? 'src-tauri/target/debug/prompt-pro')
const HELPER = join(dirname(BIN), 'promptpro-host')

test('W-91 The registered helper still answers after an app run from an AppImage mount is closed and the mount is gone', async () => {
  resetData()
  const chrome = join(homedir(), '.config/google-chrome')
  const manifest = join(chrome, 'NativeMessagingHosts/com.promptpro.host.json')
  rmSync(chrome, { recursive: true, force: true })
  mkdirSync(chrome, { recursive: true })
  // What an AppImage does: the app and its helper run from a temporary folder named in APPDIR.
  const mount = mkdtempSync(join(tmpdir(), '.mount_prompt'))
  for (const file of [BIN, HELPER]) copyFileSync(file, join(mount, file.slice(dirname(BIN).length + 1)))
  const app = spawn(join(mount, 'prompt-pro'), [], { env: { ...process.env, APPDIR: mount }, stdio: 'ignore' })
  const closed = new Promise(done => app.once('exit', done))
  try {
    for (let i = 0; i < 60 && !existsSync(manifest); i++) await sleep(250)
    const { path } = JSON.parse(readFileSync(manifest, 'utf8'))
    app.kill()
    await closed
    rmSync(mount, { recursive: true })
    assert.equal(path, join(homedir(), '.local/share/com.promptpro.dev/promptpro-host'))
    assert.equal(askHelper({ type: 'ping' }, path).status, 'ok')
  } finally {
    app.kill('SIGKILL')
    rmSync(mount, { recursive: true, force: true })
    rmSync(chrome, { recursive: true, force: true })
  }
})

/** Sends one native-messaging request to the helper (the bundled one by default), as the extension does. */
function askHelper(request, host = HELPER) {
  const body = Buffer.from(JSON.stringify(request))
  const head = Buffer.alloc(4)
  head.writeUInt32LE(body.length)
  const out = spawnSync(host, { input: Buffer.concat([head, body]), timeout: 15000 })
  assert.equal(out.status, 0, `helper failed: ${out.stderr}`)
  return JSON.parse(out.stdout.subarray(4, 4 + out.stdout.readUInt32LE(0)).toString())
}

test('W-92 A prompt saved through the extension helper appears in the open app', async () => {
  resetData()
  const text = `Saved in the browser ${Date.now()}`
  const app = await launch()
  try {
    await app.seeText('Prompts')
    const reply = askHelper({ type: 'save_prompt', text, category: 'Browser' })
    assert.equal(reply.status, 'ok', JSON.stringify(reply))
    await app.seeText(text) // without the window getting the focus
  } finally {
    await app.quit()
  }
})


test('W-90 Share prompts between the Chrome extension and the app', async () => {
  resetData()
  const chromium = join(homedir(), '.config/chromium')
  rmSync(chromium, { recursive: true, force: true })
  mkdirSync(chromium, { recursive: true }) // installed, so the app registers its helper for it
  const fromApp = `Made in the app ${Date.now()}`
  const fromExtension = `Saved in the extension ${Date.now()}`
  const app = await launch()
  let browser
  try {
    await app.clickButton('New')
    await app.fill('#prompt-main-textarea', fromApp)
    await app.clickCss('form button[type="submit"]')
    await app.seeText(fromApp)

    browser = await openExtension(chromium)
    await app.step('extension lists the app prompt through the helper', async () => {
      const listed = await browser.send({ action: 'LIST_PROMPTS' })
      assert.equal(listed.isNative, true, 'the extension fell back to its own storage')
      assert.ok(listed.prompts.some(p => p.text === fromApp), JSON.stringify(listed.prompts.map(p => p.text)))
    })
    await app.step('extension saves a prompt through the helper', async () => {
      const saved = await browser.send({ action: 'SAVE_PROMPT', prompt: { text: fromExtension, category: 'Browser' } })
      assert.equal(saved.success, true, JSON.stringify(saved))
    })
    await app.run(`window.dispatchEvent(new Event('focus'))`)
    await app.seeText(fromExtension)
  } finally {
    await browser?.close()
    await app.quit()
    try { rmSync(chromium, { recursive: true, force: true, maxRetries: 5 }) } catch { /* never hide the test's own error */ }
  }
})

/** Starts the app on an empty library and the extension on the Chromium profile the app registers its helper for. */
async function withExtension(fn, options) {
  resetData()
  const chromium = join(homedir(), '.config/chromium')
  rmSync(chromium, { recursive: true, force: true })
  mkdirSync(chromium, { recursive: true }) // installed, so the app registers its helper for it
  const app = await launch()
  let browser
  try {
    await app.seeText('Prompts')
    const manifest = join(chromium, 'NativeMessagingHosts/com.promptpro.host.json')
    for (let i = 0; i < 60; i++) {
      try { readFileSync(manifest); break } catch { await sleep(250) }
    }
    browser = await openExtension(chromium, options)
    await fn(app, browser)
  } finally {
    await browser?.close()
    await app.quit()
    try { rmSync(chromium, { recursive: true, force: true, maxRetries: 5 }) } catch { /* never hide the test's own error */ }
  }
}

/** Lists the library through the extension, failing if it fell back to its own storage. */
async function listed(browser) {
  const reply = await browser.send({ action: 'LIST_PROMPTS' })
  assert.equal(reply.isNative, true, 'the extension fell back to its own storage')
  return reply.prompts
}

/** Saves `texts` into the library through the helper and returns their ids, as the extension lists them. */
async function seed(browser, ...texts) {
  for (const text of texts) assert.equal(askHelper({ type: 'save_prompt', text, category: 'Seeded' }).status, 'ok')
  const prompts = await listed(browser)
  return texts.map(text => {
    const p = prompts.find(q => q.text === text)
    assert.ok(p, `${text} is not listed`)
    return p.id
  })
}

const refocus = app => app.run(`window.dispatchEvent(new Event('focus'))`)

test('W-93 Delete a prompt from the extension and it leaves the app', async () => {
  await withExtension(async (app, browser) => {
    const gone = `Delete me ${Date.now()}`
    const kept = `Keep me ${Date.now()}`
    const [id] = await seed(browser, gone, kept)
    await refocus(app)
    await app.seeText(gone)
    assert.equal((await browser.send({ action: 'DELETE_PROMPT', id })).success, true)
    const texts = (await listed(browser)).map(p => p.text)
    assert.ok(!texts.includes(gone) && texts.includes(kept), JSON.stringify(texts))
    await refocus(app)
    await app.seeText(kept)
    await app.neverText(gone)
  })
})

test('W-94 Mark a prompt as a favourite from the extension and the app lists it under Favorites', async () => {
  await withExtension(async (app, browser) => {
    const fav = `Favourite from the browser ${Date.now()}`
    const other = `Not a favourite ${Date.now()}`
    const [id] = await seed(browser, fav, other)
    assert.equal((await browser.send({ action: 'TOGGLE_FAVORITE', id })).success, true)
    const prompts = await listed(browser)
    assert.equal(prompts.find(p => p.text === fav).is_favorite, true, JSON.stringify(prompts))
    assert.equal(prompts.find(p => p.text === other).is_favorite, false, JSON.stringify(prompts))
    await refocus(app)
    await app.seeText(other)
    await app.clickButton('Favorites')
    await app.seeText(fav)
    await app.neverText(other)
  })
})

test('W-95 Fill a prompt from the extension: variables and an included prompt from the library', async () => {
  await withExtension(async (app, browser) => {
    const signoff = `Best regards from the library ${Date.now()}`
    const [id] = await seed(browser, signoff)
    const reply = await browser.send({ action: 'RESOLVE_TEMPLATE', text: `Dear {{name}},\n{{include:${id}}}`, variables: { name: 'Ada' } })
    assert.equal(reply.success, true, JSON.stringify(reply))
    // Only the helper can include another prompt: the extension's own fallback has no library to read.
    assert.equal(reply.resolved, `Dear Ada,\n${signoff}`, JSON.stringify(reply))
  })
})

test('W-96 Insert a prompt from the extension into the text box last clicked on a web page', async () => {
  // The extension's page script runs on http://127.0.0.1 pages; two text boxes, the second one clicked.
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end(req.url.includes('no-box')
      ? '<!doctype html><title>Article</title><p id="plain">Nothing to type into</p>'
      : '<!doctype html><title>Chat</title><textarea id="first"></textarea><textarea id="second"></textarea><p id="plain">Not a text box</p>')
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${server.address().port}/`
  try {
    await withExtension(async (app, browser) => {
      const text = `Inserted from the extension ${Date.now()}`
      const page = await browser.openTab(url)
      const clickOn = async css => {
        const [x, y] = await page.value(`(() => { const r = document.querySelector('${css}').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()`)
        for (const type of ['mousePressed', 'mouseReleased']) {
          await page.call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
        }
      }
      await clickOn('#second')
      assert.equal(await page.value('document.activeElement.id'), 'second')
      await clickOn('#plain') // focus leaves the text box; the extension still targets the last one clicked
      assert.notEqual(await page.value('document.activeElement.id'), 'second')
      // The answer comes once the text is in the box, so the box is checked straight away.
      assert.deepEqual(await browser.send({ action: 'INJECT_INTO_ACTIVE_TAB', text }), { success: true })
      assert.deepEqual(await page.value(`[document.querySelector('#first').value, document.querySelector('#second').value]`), ['', text])

      // A page with nothing to type into: Insert says it failed, so the side panel copies the text instead.
      await browser.openTab(`${url}no-box`)
      const failed = await browser.send({ action: 'INJECT_INTO_ACTIVE_TAB', text })
      assert.equal(failed.success, false, `reply: ${JSON.stringify(failed)}`)
      assert.ok(failed.error, 'the reply says why')
    })
  } finally {
    server.close()
  }
})

test('W-101 The web page cannot read the in-page picker: prompts, the variables form or the clipboard', async () => {
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end('<!doctype html><title>Chat</title><textarea id="box"></textarea>')
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${server.address().port}/`
  try {
    await withExtension(async (app, browser) => {
      const secret = `Private prompt ${Date.now()}`
      await seed(browser, `${secret} about {{topic}}`)
      const page = await browser.openTab(url)
      await page.value(`document.querySelector('#box').focus()`)
      const worker = await browser.worker()
      try {
        await worker.value(`chrome.tabs.query({ active: true, lastFocusedWindow: true }).then(([t]) => onContextMenuClicked({ menuItemId: 'promptpro_open_picker' }, t))`)
      } finally {
        worker.close()
      }
      const picker = await browser.pickerFrame()
      try {
        // The picker shows the private prompt, and its variables form once the prompt is chosen.
        for (let i = 0; i < 40 && !(await picker.value(`document.body.innerText.includes(${JSON.stringify(secret)})`)); i++) await sleep(250)
        assert.ok(await picker.value(`document.body.innerText.includes(${JSON.stringify(secret)})`), 'the picker does not list the prompt')
        await picker.value(`[...document.querySelectorAll('.promptpro-item')].find(e => e.textContent.includes(${JSON.stringify(secret)})).click()`)
        for (let i = 0; i < 20 && !(await picker.value(`!!document.querySelector('.promptpro-vars-form input')`)); i++) await sleep(250)
        assert.ok(await picker.value(`!!document.querySelector('.promptpro-vars-form input')`), 'no variables form')
        // Back returns to the list with its parts one above the other; the prompt opens the form again.
        await picker.value(`document.querySelector('#promptpro-btn-cancel-vars').click()`)
        assert.ok(await picker.value(PICKER_STACKED), 'after Back, the picker lays out its parts side by side')
        await picker.value(`[...document.querySelectorAll('.promptpro-item')].find(e => e.textContent.includes(${JSON.stringify(secret)})).click()`)
        for (let i = 0; i < 20 && !(await picker.value(`!!document.querySelector('.promptpro-vars-form input')`)); i++) await sleep(250)
        assert.ok(await picker.value(`!!document.querySelector('.promptpro-vars-form input')`), 'no variables form after Back')

        // What the page's own JavaScript can reach: every element, attribute, open shadow root and frame.
        const seen = await page.value(`(() => {
          const out = [document.documentElement.outerHTML]
          const walk = root => root.querySelectorAll('*').forEach(el => {
            for (const a of el.attributes) out.push(a.value)
            if (el.shadowRoot) { out.push(el.shadowRoot.innerHTML); walk(el.shadowRoot) }
            if (el.tagName === 'IFRAME') {
              try { out.push(el.contentDocument?.documentElement?.outerHTML ?? '') } catch (e) { out.push('blocked') }
              try { out.push(String(el.contentWindow.document)) } catch (e) { out.push('blocked') }
            }
          })
          walk(document)
          return { text: out.join(' | '), frames: document.querySelectorAll('iframe').length, open: [...document.querySelectorAll('*')].some(e => e.shadowRoot) }
        })()`)
        assert.equal(seen.frames, 1, 'the picker is not in a frame')
        assert.equal(seen.open, false, 'an open shadow root is readable by the page')
        assert.ok(!seen.text.includes(secret), 'the page can read the private prompt')
        assert.ok(!seen.text.includes('promptpro-vars-form'), 'the page can read the variables form')

        // The picker still inserts into the page: fill the variable and insert.
        await picker.value(`(() => { const i = document.querySelector('.promptpro-vars-form input'); i.value = 'tests'; i.dispatchEvent(new Event('input', { bubbles: true })) })()`)
        await picker.value(`document.querySelector('#promptpro-btn-inject-vars').click()`)
      } finally {
        picker.close()
      }
      let inserted = ''
      for (let i = 0; i < 40 && !inserted; i++) {
        inserted = await page.value(`document.querySelector('#box').value`)
        if (!inserted) await sleep(250)
      }
      assert.equal(inserted, `${secret} about tests`)
      assert.equal(await page.value(`document.querySelectorAll('iframe').length`), 0, 'the picker frame stayed open')

      // A picker that the page adds by itself, with a token it made up, lists nothing.
      const asker = await browser.worker()
      const address = await asker.value(`chrome.runtime.getURL('picker/picker.html')`).finally(() => asker.close())
      await page.value(`(() => {
        const f = document.createElement('iframe')
        f.onload = () => f.contentWindow.postMessage({ token: 'made-up' }, '*')
        f.src = ${JSON.stringify(address)}
        document.body.append(f)
      })()`)
      const own = await browser.pickerFrame()
      try {
        for (let i = 0; i < 20 && !(await own.value(`!!document.querySelector('.promptpro-search-input')`)); i++) await sleep(250)
        await sleep(1500)
        assert.ok(await own.value(`!!document.querySelector('.promptpro-search-input')`), 'the page did not load the picker, so this checks nothing')
        assert.equal(await own.value(`document.querySelectorAll('.promptpro-item').length`), 0, 'a picker the page added lists prompts')
      } finally {
        own.close()
      }
    })
  } finally {
    server.close()
  }
})

test('W-102 Manage the library from the side panel: new, search, category, favourite, edit and delete', async () => {
  await withExtension(async (app, browser) => {
    const ui = browser.ui
    const text = `Side panel prompt ${Date.now()}`
    const card = `[...document.querySelectorAll('.prompt-card')].find(c => c.textContent.includes(${JSON.stringify(text)}))`
    // A side panel is often narrow: the header still fits it, and New is in reach.
    await ui.width(320)
    await ui.until(`(() => { const h = document.querySelector('.app-header'), n = document.querySelector('#btn-new-prompt').getBoundingClientRect()
      return innerWidth === 320 && h.scrollWidth <= h.clientWidth && n.right <= innerWidth })()`, 'the header to fit a 320 px side panel')
    await ui.click('#btn-new-prompt')
    await ui.until(`getComputedStyle(document.querySelector('#edit-modal')).display !== 'none'`, 'the New Prompt form')
    await ui.width()
    await ui.type('#edit-prompt-text', text)
    await ui.type('#edit-prompt-category', 'Writing')
    await ui.click('#edit-modal-save')
    await ui.until(`!!${card}`, 'the new card')
    assert.ok((await listed(browser)).some(p => p.text === text && p.category === 'Writing'), 'not saved in the library')
    await refocus(app)
    await app.seeText(text)

    // Search narrows the list; clearing it brings everything back.
    const other = `Unrelated ${Date.now()}`
    await seed(browser, other)
    await ui.click('#btn-sync')
    await ui.until(`document.body.innerText.includes(${JSON.stringify(other)})`, 'the seeded prompt after Sync')
    await ui.type('#search-input', 'Side panel prompt')
    await ui.until(`!document.body.innerText.includes(${JSON.stringify(other)}) && !!${card}`, 'search to filter')
    await ui.click('#search-clear-btn')
    await ui.until(`document.body.innerText.includes(${JSON.stringify(other)})`, 'search to clear')

    // A category pill shows only that category.
    await ui.click('.cat-pill', 'Writing')
    await ui.until(`!!${card} && !document.body.innerText.includes(${JSON.stringify(other)})`, 'the Writing category')
    await ui.click('.cat-pill', 'All')

    // The star marks a favourite, in the library too, and the Favs pill lists it.
    await ui.value(`${card}.querySelector('.star-btn').setAttribute('data-test-target', '1')`)
    await ui.click('[data-test-target="1"]')
    await ui.until(`${card}?.classList.contains('is-favorite')`, 'the star')
    assert.equal((await listed(browser)).find(p => p.text === text).is_favorite, true)
    await ui.click('.cat-pill', 'Favs')
    await ui.until(`!!${card} && !document.body.innerText.includes(${JSON.stringify(other)})`, 'the Favs pill')
    await ui.click('.cat-pill', 'All')

    // Edit changes the text in the library and the app.
    const edited = `${text} edited`
    await ui.value(`${card}.querySelector('[title="Edit Prompt"]').setAttribute('data-test-target', '2')`)
    await ui.click('[data-test-target="2"]')
    await ui.until(`document.querySelector('#edit-prompt-text').value === ${JSON.stringify(text)}`, 'the Edit form')
    await ui.type('#edit-prompt-text', edited)
    await ui.click('#edit-modal-save')
    await ui.until(`document.body.innerText.includes(${JSON.stringify(edited)})`, 'the edited card')
    const after = await listed(browser)
    assert.ok(after.some(p => p.text === edited) && !after.some(p => p.text === text), JSON.stringify(after.map(p => p.text)))
    await refocus(app)
    await app.seeText(edited)

    // Delete asks inside the panel. Cancel and Escape keep the prompt; Delete removes it from the library and the app.
    const editedCard = `[...document.querySelectorAll('.prompt-card')].find(c => c.textContent.includes(${JSON.stringify(edited)}))`
    const asking = `getComputedStyle(document.querySelector('#delete-modal')).display !== 'none'`
    for (const keep of [() => ui.click('#delete-modal-cancel'), () => ui.key('Escape')]) {
      await ui.clickWithin(editedCard, '[title="Delete Prompt"]')
      await ui.until(`${asking} && document.querySelector('#delete-modal-text').textContent === ${JSON.stringify(edited)}`, 'the delete question')
      await keep()
      await ui.until(`!(${asking}) && !!${editedCard}`, 'the question to close and the card to stay')
      assert.ok((await listed(browser)).some(p => p.text === edited), 'deleted without a yes')
    }
    await ui.clickWithin(editedCard, '[title="Delete Prompt"]')
    await ui.click('#delete-modal-confirm')
    await ui.until(`!${editedCard}`, 'the card to go')
    await ui.until(`document.querySelector('#toast-container').innerText.includes('Prompt deleted')`, 'the deleted message')
    assert.ok(!(await listed(browser)).some(p => p.text === edited), 'still in the library')
    await refocus(app)
    await app.neverText(edited)
  })
})

test('W-103 Copy and insert a prompt from its side panel card, filling its variables first', async () => {
  await withPage(url => withExtension((app, browser) => copyAndInsertFromCard(browser, url, seed)))
})

test('W-104 Use the side panel clip stream: starts empty, grab (never a secret), select, merge, JSON, clean, copy, insert, pop, delete and purge', async () => {
  await withPage(url => withExtension((app, browser) => clipStream(browser, url)))
})

test('W-105 Run a prompt from the side panel command bar, and switch views and sound', async () => {
  await withPage(url => withExtension((app, browser) => commandBar(browser, url, seed)))
})

test('W-106 Search the in-page picker and choose a prompt with the keyboard', async () => {
  await withPage(url => withExtension(async (app, browser) => {
    const worker = await browser.worker()
    try {
      // Pressing the shortcuts is checked by hand (W-107); here, that Chromium registered them and knows every permission.
      const names = await worker.value(`chrome.commands.getAll().then(all => all.map(c => c.name).sort())`)
      assert.deepEqual(names, ['_execute_action', 'inject_prompt'])
      const { asked, granted } = await worker.value(`chrome.permissions.getAll().then(p => ({ asked: chrome.runtime.getManifest().permissions, granted: p.permissions }))`)
      // The developer tools tab (devtools_page) brings the "devtools" permission with it.
      assert.deepEqual([...granted].sort(), [...asked, 'devtools'].sort(), 'the browser grants other permissions than the manifest asks for')
    } finally {
      worker.close()
    }
    await pickerByKeyboard(browser, url, seed)
    await pickerBlanks(browser, url, seed)
  }))
})

test('W-113 A prompt with hidden characters asks before the picker inserts it, and Strip and insert drops them', async () => {
  await withPage(url => withExtension((app, browser) => pickerHiddenChars(browser, url, seed)))
})

test('W-116 Always strip on a site inserts there without asking, and Remove in the side panel asks again', async () => {
  await withPage(url => withExtension((app, browser) => pickerAlwaysStrip(browser, url, seed)))
})

test('W-151 Choose light or dark once: the app and the side panel take it over from each other', async () => {
  await withExtension(async (app, browser) => {
    const ui = browser.ui, light = `document.documentElement.classList.contains('light')`
    const appIs = theme => app.waitFor(`the app in ${theme}`, `return document.documentElement.classList.contains('dark') === (arguments[0] === 'dark')`, theme)
    await app.run(`document.querySelector('[aria-label="Toggle color scheme"]').click()`) // a first choice, whatever the system uses
    const first = await app.run(`return document.documentElement.classList.contains('dark') ? 'dark' : 'light'`)
    await ui.leave()
    await ui.enter()
    await ui.until(`${light} === ${first === 'light'}`, `the side panel in ${first}`)

    const other = first === 'light' ? 'dark' : 'light'
    await ui.click('#btn-theme')
    await ui.until(`${light} === ${other === 'light'}`, `the side panel in ${other}`)
    await appIs(other) // without a click or a focus in the app

    // The DevTools tab writes the same setting: the open side panel follows at once.
    assert.equal((await browser.send({ action: 'SET_THEME', theme: first })).theme, first)
    await ui.until(`${light} === ${first === 'light'}`, `the side panel in ${first} again`)
    await appIs(first)
    assert.equal((await browser.send({ action: 'SET_THEME', theme: 'pink' })).success, false)
  })
})

test('W-97 Save text selected on a web page as a prompt, as the right-click menu item does', async () => {
  await withExtension(async (app, browser) => {
    const text = `Selected on a web page ${Date.now()}`
    const worker = await browser.worker()
    try {
      // What Chromium passes when "PromptPro: Save Selection as Prompt" is chosen.
      await worker.value(`onContextMenuClicked({ menuItemId: 'promptpro_save_selection', selectionText: ${JSON.stringify(`  ${text}\n`)} }, { url: 'https://example.com/article' })`)
    } finally {
      worker.close()
    }
    const saved = (await listed(browser)).find(p => p.text === text)
    assert.ok(saved, 'the selection was not saved into the library')
    assert.equal(saved.category, 'Saved')
    await refocus(app)
    await app.seeText(text)
  })
})

test('W-109 Save Selection on a password manager, bank or sign-in site saves nothing and says why', async () => {
  await withPage(url => withExtension((app, browser) => blockedSite(browser, url)))
})

test('W-110 Add and remove your own blocked sites in the side panel, and Save Selection follows the list', async () => {
  await withPage(url => withExtension((app, browser) => ownBlockedSites(browser, url)))
})

test('W-120 The open side panel shows prompts saved by Save Selection or the desktop app, without refresh', async () => {
  await withPage(url => withExtension((app, browser) => panelFollowsSaves(browser, url, seed)))
})

test('W-140 A prompt saved from the developer tools tab is in the library, and the open side panel shows it', async () => {
  const targets = async part => (await (await fetch('http://127.0.0.1:9333/json/list')).json()).filter(t => t.url.includes(part))
  await withPage(url => withExtension(async (app, browser) => {
    await listed(browser)
    await browser.openTab(url)
    // Every tab has its own developer tools here, the side panel's too. Their own code shows the PromptPro tab;
    // the one that can read the web page is the one to use.
    let panel, text = ''
    for (let i = 0; i < 40 && !panel; i++) {
      for (const t of await targets('devtools://')) {
        const tools = await devtools(t.webSocketDebuggerUrl)
        await tools.evaluate(`(async () => {
          const inspector = (await import('./ui/legacy/legacy.js')).InspectorView.InspectorView.instance()
          const id = inspector.tabbedPane.tabIds().find(t => /PromptPro$/.test(t))
          if (id) await inspector.showPanel(id)
        })()`)
        tools.close()
      }
      for (const t of await targets('/devtools/panel.html')) {
        const one = await devtools(t.webSocketDebuggerUrl)
        await one.evaluate(`document.getElementById('look')?.click()`)
        await sleep(700)
        text = (await one.evaluate(`document.getElementById('text')?.value`)).result?.result?.value || ''
        if (text.includes(url)) { panel = one; break }
        one.close()
      }
      if (!panel) await sleep(250)
    }
    assert.ok(panel, `no PromptPro tab read ${url}; the last one wrote: ${text}`)
    const said = async want => {
      let state = ''
      for (let i = 0; i < 40 && state !== want; i++) { await sleep(250); state = await panel.value(`document.getElementById('state').textContent`) }
      assert.equal(state, want)
    }
    await panel.value(`document.getElementById('save').click(), 1`)
    await said('Saved to PromptPro, in Debugging.')
    await browser.ui.until(`[...document.querySelectorAll('.prompt-card')].some(c => c.innerText.includes('this page: '))`, 'the saved prompt in the open side panel, without pressing refresh')
    await panel.value(`document.getElementById('save').click(), 1`)
    await said('Already saved, in Debugging.')
    const saved = (await listed(browser)).filter(p => p.text === text)
    assert.deepEqual(saved.map(p => p.category), ['Debugging'])
    panel.close()
  }, { args: ['--no-sandbox', '--auto-open-devtools-for-tabs'] }))
})

test('W-124 Prompts saved, edited, starred and deleted while the app cannot be reached are in the library once it can', async () => {
  await withExtension(async (app, browser) => {
    const ui = browser.ui
    const now = Date.now()
    const [starred, edited, deleted, created, selected] = ['Star', 'Edit', 'Delete', 'New', 'Selected'].map(w => `${w} offline ${now}`)
    const [starId, editId, deleteId] = await seed(browser, starred, edited, deleted)
    const manifest = join(homedir(), '.config/chromium/NativeMessagingHosts/com.promptpro.host.json')
    renameSync(manifest, `${manifest}.away`) // the browser no longer finds the helper
    try {
      await ui.click('#btn-new-prompt')
      await ui.type('#edit-prompt-text', created)
      await ui.click('#edit-modal-save')
      await ui.until(`document.querySelector('#toast-container').innerText.includes('Saved in this browser.')`, 'the message that the app was not reached')
      for (const message of [
        { action: 'TOGGLE_FAVORITE', id: starId },
        { action: 'SAVE_PROMPT', prompt: { id: editId, text: `${edited} changed`, category: 'Seeded' } },
        { action: 'DELETE_PROMPT', id: deleteId },
      ]) {
        const reply = await browser.send(message)
        assert.deepEqual([reply.success, reply.isNative], [true, false], JSON.stringify(reply))
      }
      const worker = await browser.worker()
      try {
        await worker.value(`onContextMenuClicked({ menuItemId: 'promptpro_save_selection', selectionText: ${JSON.stringify(selected)} }, { url: 'https://example.com/article' })`)
      } finally {
        worker.close()
      }
    } finally {
      renameSync(`${manifest}.away`, manifest)
    }
    const library = await listed(browser)
    const texts = library.map(p => p.text)
    for (const text of [created, selected, `${edited} changed`]) assert.equal(texts.filter(t => t === text).length, 1, `${text}: ${JSON.stringify(texts)}`)
    assert.ok(!texts.includes(edited) && !texts.includes(deleted), JSON.stringify(texts))
    assert.equal(library.find(p => p.id === starId).is_favorite, true)
    await refocus(app)
    await app.seeText(created)
    await app.seeText(selected)
    await app.neverText(deleted)
  })
})

test('W-154 Export the prompts kept in the browser to a file that PromptPro imports', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'promptpro-export-'))
  const downloads = join(profile, 'downloads')
  mkdirSync(join(profile, 'Default'))
  mkdirSync(downloads)
  writeFileSync(join(profile, 'Default/Preferences'), JSON.stringify({ download: { default_directory: downloads, prompt_for_download: false } }))
  const cli = join(dirname(resolve(process.env.PROMPTPRO_BIN ?? 'src-tauri/target/debug/prompt-pro')), 'promptpro-cli')
  const env = { ...process.env }
  delete env.PROMPTPRO_DB_PATH // the program finds the library where the app keeps it
  const title = `Exported prompt ${Date.now()}`
  const text = `${title}\n"quotes", ünïcode and a second line`
  let browser, app
  try {
    browser = await openExtension(profile)
    const { ui, send } = browser
    await ui.until(`document.querySelector('#daemon-status .status-label')?.textContent === 'Browser Local'`, 'the Browser Local status')
    await ui.until(`chrome.storage.local.get('prompts').then(s => s.prompts?.length > 1)`, 'the starter prompts')
    await send({ action: 'SAVE_PROMPT', prompt: { id: crypto.randomUUID(), text, category: 'Travel', is_favorite: true, variables: [] } })
    const kept = (await send({ action: 'LIST_PROMPTS' })).prompts
    assert.ok(kept.length > 1, 'expected the starter prompts too')
    await ui.click('#btn-sync')
    await ui.until(`!!${cardWith(title)}`, 'the new card')
    // A search narrows what is shown, not what is exported.
    await ui.type('#search-input', title)
    await ui.until(`document.querySelectorAll('.prompt-card').length === 1`, 'the search result')
    await ui.click('#btn-export')
    const exported = () => readdirSync(downloads).filter(f => /^promptpro-export-\d{4}-\d\d-\d\d\.json$/.test(f))
    for (let i = 0; i < 40 && !exported().length; i++) await sleep(250)
    assert.equal(exported().length, 1, `downloaded: ${readdirSync(downloads)}`)
    const file = join(downloads, exported()[0])

    const run = (...args) => {
      const out = spawnSync(cli, args, { env, input: '', timeout: 15000 })
      assert.equal(out.status, 0, `promptpro ${args.join(' ')}: ${out.stderr}`)
      return out.stdout.toString()
    }
    // Later the person installs the app. This browser profile has no helper, so only the file brings the prompts.
    resetData()
    app = await launch()
    await app.seeText('No prompts found')
    run('import', file)
    await app.run(`window.dispatchEvent(new Event('focus'))`)
    await app.seeText(title)
    // The program's own export shows everything the import stored.
    const stored = JSON.parse(run('export')).prompts
    const facts = list => list.map(p => [p.id, p.text, p.category, p.is_favorite]).sort()
    const mine = new Set(kept.map(p => p.id))
    assert.deepEqual(facts(stored.filter(p => mine.has(p.id))), facts(kept))
  } finally {
    await app?.quit()
    await browser?.close()
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5 }) } catch { /* never hide the test's own error */ }
  }
})

test('W-108 Use the extension without the desktop app: library, insert and grab work from its own storage', async () => {
  // A person who installs only the extension: no app, so no helper is registered in this profile.
  const profile = mkdtempSync(join(tmpdir(), 'promptpro-no-helper-'))
  try {
    await withPage(url => withoutTheApp(() => openExtension(profile), url))
  } finally {
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5 }) } catch { /* never hide the test's own error */ }
  }
})
