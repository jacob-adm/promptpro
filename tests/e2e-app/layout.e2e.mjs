// Layout workflows, driven on the real app.
// Test names start with the workflow ID from docs/workflows.md.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { launch, resetData, startDriver, stopDriver } from './app.mjs'

before(startDriver)
after(stopDriver)

// Every page in the navigation, as the phone menu lists them.
const PAGES = ['Prompts', 'Inbox', 'Clip queue', 'Settings', 'Text inspector', 'Libraries', 'A/B testing', 'Privacy']

test('W-86 Use PromptPro at phone width', async () => {
  resetData()
  const app = await launch()
  try {
    await app.step('resize to 390 x 844', () => app.resize(390, 844))
    await app.step('the window is phone width', () => app.waitFor('innerWidth <= 420', 'return window.innerWidth <= 420'))
    for (const page of PAGES) {
      await app.clickCss('button[aria-label="Menu"]')
      await app.go(page)
      await app.step(`${page} fits without sideways scrolling`, async () => {
        try {
          await app.waitFor(`${page} to fit`, `
            return !document.getElementById("nav-mobile") && document.documentElement.scrollWidth <= window.innerWidth`)
        } catch (e) {
          // Name the widest elements that stick out, so the failure says what to fix.
          const wide = await app.run(`return [...document.querySelectorAll('body *')]
            .filter(el => el.getBoundingClientRect().right > window.innerWidth + 1)
            .map(el => ({ el, w: Math.round(el.getBoundingClientRect().right) }))
            .filter(({ el }) => ![...el.children].some(c => c.getBoundingClientRect().right > window.innerWidth + 1))
            .slice(0, 5).map(({ el, w }) => {
              const box = el.closest('button, a, input, select, textarea, p, h1, h2, h3, li') || el
              const row = box.parentElement
              return box.tagName.toLowerCase() + ' "' + (box.textContent || '').trim().slice(0, 30) + '" right=' + w +
                ' in ' + row.tagName.toLowerCase() + '.' + [...row.classList].join('.')
            })`)
          throw new Error(`${e.message}; sticking out: ${JSON.stringify(wide)}`)
        }
      })
    }
  } finally {
    await app.quit()
  }
})

test('layout: drop-downs follow the theme, Prompts controls fit, one scroll on a phone', async () => {
  resetData()
  const app = await launch()
  try {
    const contextId = (await app.ipc('get_contexts')).ok[0].id
    for (const category of ['Code review', 'Debugging', 'Writing', 'Planning', 'Research'])
      await app.ipc('create_prompt', { input: { text: `A ${category} prompt`, category, contextId } })
    // The window loaded its prompt list at start; reload so it shows the prompts made above.
    await app.run('location.reload(); return true')
    await app.waitFor('the app after reload', `return !!document.querySelector('nav[aria-label="Main"]')`)
    await app.resize(1280, 800)

    await app.go('Settings')
    const selects = await app.run(`return [...document.querySelectorAll('select')].map(s => ({
      name: s.getAttribute('aria-label'), appearance: getComputedStyle(s).appearance || getComputedStyle(s).webkitAppearance }))`)
    assert.ok(selects.length > 0, 'no drop-downs on Settings')
    assert.deepEqual(selects.filter(s => s.appearance !== 'none'), [], 'drop-downs drawn as native controls')

    await app.go('Prompts')
    await app.step('the category chips are shown', () => app.waitFor('chips', `
      return [...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Research')`))
    const fit = await app.run(`
      const search = document.querySelector('input[placeholder^="Search prompts"]')
      const box = search.parentElement.closest('div.flex.flex-col').getBoundingClientRect()
      const chips = [...document.querySelectorAll('button')].filter(b => ['All', 'Code review', 'Research'].includes(b.textContent.trim()))
      const cut = chips.filter(b => { const r = b.getBoundingClientRect(); return r.right > box.right + 1 || r.left < box.left - 1 })
        .map(b => b.textContent.trim())
      const cs = getComputedStyle(search)
      const ctx = document.createElement('canvas').getContext('2d')
      ctx.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily
      const room = search.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
      return { cut, placeholder: Math.ceil(ctx.measureText(search.placeholder).width), room: Math.floor(room) }`)
    assert.deepEqual(fit.cut, [], 'category chips cut off at 1280 px')
    assert.ok(fit.placeholder <= fit.room, `search placeholder cut: needs ${fit.placeholder} px, has ${fit.room}`)

    await app.resize(390, 844)
    await app.step('the window is phone width', () => app.waitFor('innerWidth <= 420', 'return window.innerWidth <= 420'))
    const inner = await app.run(`return [...document.querySelectorAll('main *, #root *')]
      .filter(el => { const o = getComputedStyle(el).overflowY; return (o === 'auto' || o === 'scroll') && el.scrollHeight > el.clientHeight + 1 })
      .filter(el => el.querySelector('[class*="rounded-xl"]') && el.clientHeight > 150)
      .map(el => el.className.slice(0, 80))`)
    assert.deepEqual(inner, [], 'the prompt list scrolls inside the page')
  } finally {
    await app.quit()
  }
})
