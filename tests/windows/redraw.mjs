// Does the side panel's list keep its place when a tab finishes loading? Made-up profile, no app, no window.
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
const R = process.cwd()
process.chdir(R)
const { openExtension, withPage, cardWith, focusBox, sleep } = await import(pathToFileURL(join(R, 'tests/e2e-app/chromium.mjs')).href)
const profile = mkdtempSync(join(tmpdir(), 'ppm-'))
const browser = await openExtension(profile, { browser: process.argv[3], pipe: true, args: (process.argv[4] ?? '').split(' ').filter(Boolean) })
try {
  const ui = browser.ui
  console.log('status', JSON.stringify(await browser.send({ action: 'CHECK_STATUS' })))
  await ui.until(`document.querySelectorAll('.prompt-card').length > 0`, 'cards')
  await ui.value(`(() => { window.log = []; const t0 = performance.now(); const main = document.querySelector('.prompts-main')
    const note = what => log.push(Math.round(performance.now() - t0) + ' ' + what + ' top=' + Math.round(main.scrollTop) + ' ' + document.visibilityState + where())
    const where = () => { const all = [...document.querySelectorAll('.prompt-card')]; const i = all.findIndex(c => c.innerText.includes(window.wanted)); return i < 0 ? ' not listed' : ' card ' + (i + 1) + ' of ' + all.length + ' y=' + Math.round(all[i].getBoundingClientRect().y) + (all[i].classList.contains('is-favorite') ? ' favourite' : '') }
    new MutationObserver(m => note('redraw')).observe(document.querySelector('#prompts-list'), { childList: true })
    main.addEventListener('scroll', () => note('scroll'))
    document.addEventListener('click', e => note('click on ' + (e.target.closest('.prompt-card')?.innerText.slice(0, 40).replace(/\\n/g, ' / ') ?? e.target.id) + ' ' + e.target.className), true)
    for (const type of ['mousedown', 'mouseup']) document.addEventListener(type, e => note(type + ' at ' + e.clientX + ',' + e.clientY), true)
    window.note = note })()`)
  console.log('view', await ui.value(`JSON.stringify({ h: innerHeight, list: document.querySelector('.prompts-main').scrollHeight, cards: [...document.querySelectorAll('.prompt-card')].map(c => c.innerText.slice(0, 30).replace(/\\n/g, '/')) })`))
  await withPage(async url => {
    for (let n = 1; n <= 3; n++) {
      const text = `Local ${n} ${Date.now()}`
      await ui.value(`window.wanted = ${JSON.stringify(text)}`)
      await ui.click('#btn-new-prompt')
      await ui.until(`getComputedStyle(document.querySelector('#edit-modal')).display !== 'none'`, 'form')
      await ui.type('#edit-prompt-text', text); await ui.type('#edit-prompt-category', 'Writing'); await ui.click('#edit-modal-save')
      await ui.until(`!!${cardWith(text)}`, 'card')
      await ui.clickWithin(cardWith(text), '.star-btn')
      await ui.until(`${cardWith(text)}?.classList.contains('is-favorite')`, 'star')
      await ui.value(`note('--- ${n}: opening a tab')`)
      const page = await browser.openTab(url)
      await focusBox(page)
      await ui.value(`note('page open')`)
      await ui.clickWithin(cardWith(text), '.btn-inject')
      await sleep(800)
      console.log(n, JSON.stringify(await page.value(`document.querySelector('#box').value`)), await ui.value(`[...document.querySelectorAll('[id$="-modal"]')].filter(m => getComputedStyle(m).display !== 'none').map(m => m.id).join() || 'no form open'`))
      await ui.value(`document.querySelector('#variable-modal').style.display = 'none'`)
      console.log('  ' + (await ui.value(`log.splice(0).join('\\n  ')`)))
    }
  })
} finally { await browser.close(); rmSync(profile, { recursive: true, force: true, maxRetries: 5 }) }
