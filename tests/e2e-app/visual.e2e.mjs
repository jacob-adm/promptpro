// Visual baselines: every screen of the real, built app, compared pixel by pixel with an approved image.
// Covers each page empty and filled, in dark and light, the editor, Live Preview, the command palette,
// the Command Deck (which has one look; it ignores the theme setting), and every page at phone width. Dates and times are masked and animations are off,
// so a baseline changes only when the screen does.
//
// A difference fails the test and saves the new image and a diff (changed pixels in red) to
// $E2E_ARTIFACTS/visual. To approve a change, run ci/e2e/run.sh with E2E_UPDATE_VISUAL=1 and copy the
// images from $E2E_ARTIFACTS/visual into tests/e2e-app/visual/.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, openAgain, resetData, startDriver, stopDriver, writeClipboard } from './app.mjs'
import { compare, decode, encode } from './png.mjs'

before(startDriver)
after(stopDriver)

const BASELINES = 'tests/e2e-app/visual'
const OUT = join(process.env.E2E_ARTIFACTS ?? '/tmp', 'visual')
const UPDATE = process.env.E2E_UPDATE_VISUAL === '1'
const PAGES = ['Prompts', 'Inbox', 'Clip queue', 'Settings', 'Text inspector', 'Libraries', 'A/B testing', 'Privacy']
const THEMES = ['dark', 'light']
const sleep = ms => new Promise(r => setTimeout(r, ms))
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

// Turns off motion, hides toasts and the caret, and replaces the digits of dates, times and
// "n minutes ago" with at least two zeros (and PM with AM), so the same screen gives the same pixels
// at any time of day.
const FREEZE = `
  if (!document.getElementById('e2e-freeze')) {
    const s = document.createElement('style'); s.id = 'e2e-freeze'
    s.textContent = '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}[data-sonner-toaster]{display:none!important}'
    document.head.appendChild(s)
  }
  const re = /\\d{4}-\\d{2}-\\d{2}(?:[-T ]\\d{2}:?\\d{2}:?\\d{2})?|\\b\\d{1,2}\\/\\d{1,2}\\/\\d{4}\\b|\\b\\d{1,2}:\\d{2}(?::\\d{2})?(?:\\s?[AaPp][Mm])?|\\b\\d+\\s(?:seconds?|minutes?|hours?|days?)\\sago\\b/g
  // A one-digit number becomes "00", so 3:05 PM and 12:05 AM give the same width.
  const mask = n => { const v = n.nodeValue.replace(re, m => m.replace(/\\d+/g, d => '0'.repeat(Math.max(2, d.length))).replace(/[AaPp]([Mm])$/, 'A$1')); if (v !== n.nodeValue) n.nodeValue = v }
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let n; (n = walk.nextNode());) mask(n)
  // A re-render between here and the screenshot (the Inbox refreshes when the backend reports a change)
  // would bring real times back, so keep masking text as it changes.
  window.__e2eMask?.disconnect()
  window.__e2eMask = new MutationObserver(records => { for (const r of records) {
    if (r.type === 'characterData') mask(r.target)
    for (const added of r.addedNodes) { if (added.nodeType === 3) mask(added); else if (added.nodeType === 1) { const w = document.createTreeWalker(added, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode());) mask(n) } } } })
  window.__e2eMask.observe(document.body, { subtree: true, childList: true, characterData: true })
  if (arguments[0] && document.activeElement && document.activeElement.blur) document.activeElement.blur()
  window.scrollTo(0, 0)
  return true`

// Measured facts about the screen being captured, saved next to it as <name>.audit.json. They are
// evidence for the audit in docs/architecture/audit.md. An unnamed control, an input named only by its
// placeholder, or a target that fails WCAG 2.2's minimum size (2.5.8) fails the test.
// Limits: content in closed <details> counts as hidden; contrast uses the nearest solid background (gradients and images are reported as unknown),
// and names follow the main ARIA rules (aria-label, aria-labelledby, <label>, text, title).
const AUDIT = `
  // Inside a closed <details> (other than its summary) nothing is rendered, though WebKit still gives it a size.
  const vis = el => { if (el.closest('details:not([open])') && !el.closest('summary')) return false
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el)
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && r.bottom > 0 && r.top < innerHeight && r.left < innerWidth }
  // Computed colours come as rgb(r, g, b[, a]) with 0-255 channels, or, for color-mix(), as color(srgb r g b[ / a]) with 0-1 channels.
  const rgba = c => { const m = c.match(/[\\d.]+/g); if (!m) return [0, 0, 0, 0]
    const v = m.map(Number), scale = c.startsWith('color(') ? 255 : 1
    return [v[0] * scale, v[1] * scale, v[2] * scale, v.length > 3 ? v[3] : 1] }
  const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
  const over = (top, under) => { const a = top[3]; return [0, 1, 2].map(i => top[i] * a + under[i] * (1 - a)).concat([1]) }
  const bgOf = el => { const layers = []
    for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e)
      if (cs.backgroundImage !== 'none') return null
      const c = rgba(cs.backgroundColor); if (c[3] > 0) { layers.push(c); if (c[3] >= 1) break } }
    let bg = [255, 255, 255, 1]; for (const l of layers.reverse()) bg = over(l, bg); return bg }
  const label = el => (el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + [...el.classList].slice(0, 2).map(c => '.' + c).join('')).slice(0, 60)
  const txt = el => [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.nodeValue).join('').trim()
  const contrast = [], unknown = [], unnamed = [], placeholderOnly = [], small = [], truncated = [], targets = []
  for (const el of document.querySelectorAll('body *')) {
    if (!vis(el)) continue
    const t = txt(el)
    if (t) {
      const cs = getComputedStyle(el), fg = rgba(cs.color), bg = bgOf(el)
      if (!bg) { unknown.push(t.slice(0, 30)) }
      else { const f = over(fg, bg), L1 = lum(f), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)
        const size = parseFloat(cs.fontSize), large = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700), need = large ? 3 : 4.5
        const hex = c => '#' + c.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('')
        if (ratio < need) contrast.push({ text: t.slice(0, 40), ratio: +ratio.toFixed(2), need, size, el: label(el), fg: hex(f), bg: hex(bg) }) }
      if (el.scrollWidth > el.clientWidth + 1 && /hidden|clip/.test(cs.overflowX + cs.overflow)) truncated.push(t.slice(0, 40))
    }
    if (el.matches('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=menuitem], [role=tab], [role=checkbox], [role=switch]')) {
      const by = el.getAttribute('aria-labelledby'), lab = el.id && document.querySelector('label[for="' + CSS.escape(el.id) + '"]')
      const name = (el.getAttribute('aria-label') || (by && by.split(' ').map(i => document.getElementById(i)?.innerText || '').join(' ')) || (lab && lab.innerText) || el.closest('label')?.innerText || (['INPUT','SELECT','TEXTAREA'].includes(el.tagName) ? '' : el.innerText) || el.getAttribute('title') || '').trim()
      if (!name) (el.getAttribute('placeholder') ? placeholderOnly : unnamed).push(label(el) + (el.getAttribute('placeholder') ? ' "' + el.getAttribute('placeholder').slice(0, 30) + '"' : ''))
      if (!['INPUT','TEXTAREA','SELECT'].includes(el.tagName) && el.tagName !== 'A') targets.push({ el, r: el.getBoundingClientRect(), name: (name || label(el)).slice(0, 30) })
    }
  }
  // WCAG 2.2 (2.5.8): a target under 24 x 24 px passes only if a 24 px circle centred on it overlaps no other
  // target, and no other undersized target's circle.
  const under = t => t.r.width < 24 || t.r.height < 24
  const centre = t => [t.r.left + t.r.width / 2, t.r.top + t.r.height / 2]
  const toRect = ([x, y], r) => Math.hypot(x - Math.max(r.left, Math.min(x, r.right)), y - Math.max(r.top, Math.min(y, r.bottom)))
  for (const t of targets.filter(under)) {
    const c = centre(t)
    const crowded = targets.some(o => o !== t && !o.el.contains(t.el) && !t.el.contains(o.el) &&
      (toRect(c, o.r) < 12 || (under(o) && Math.hypot(c[0] - centre(o)[0], c[1] - centre(o)[1]) < 24)))
    if (crowded) small.push(t.name + ' ' + Math.round(t.r.width) + 'x' + Math.round(t.r.height))
  }
  const sticking = [...document.querySelectorAll('body *')].filter(e => vis(e) && e.getBoundingClientRect().right > innerWidth + 1).length
  return { viewport: [innerWidth, innerHeight], pageScrollsSideways: document.documentElement.scrollWidth > innerWidth, sticking,
    contrast, contrastUnknown: unknown.length, unnamed, placeholderOnly, smallTargets: small, truncated }`

/** For a page taller than the window: grows the window to the page's full height, captures it as `name`
 * (a "-full" variant), and restores the size. A page that fits needs no full capture; one that has a stale
 * full-page baseline fails, so the baseline is removed when the page gets shorter. */
async function fullShot(app, name) {
  const [w, h] = await app.run('return [innerWidth, innerHeight]')
  let tall = await app.run('return document.documentElement.scrollHeight')
  if (tall <= h + 1) return existsSync(join(BASELINES, `${name}.png`)) ? `${name}: the page now fits the window; delete this full-page baseline` : null
  // Growing the window can grow the page (heights in vh), so repeat until the page stops growing.
  for (let i = 0; i < 4; i++) {
    await app.resize(w, tall)
    await sleep(300)
    const now = await app.run('return document.documentElement.scrollHeight')
    if (now <= tall) break
    tall = now
  }
  try {
    return await shot(app, name)
  } finally {
    await app.resize(w, h)
    await app.waitFor('the window back to its size', 'return innerHeight === arguments[0]', h)
  }
}

/** Captures the current screen as `name` and compares it with its baseline; returns a failure or null. */
async function shot(app, name, { blur = true } = {}) {
  await app.run(FREEZE, blur)
  await sleep(400)
  const png = await app.screenshot()
  mkdirSync(OUT, { recursive: true })
  const audit = await app.run(AUDIT)
  writeFileSync(join(OUT, `${name}.audit.json`), JSON.stringify(audit, null, 1))
  const access = [['unnamed', audit.unnamed], ['named only by a placeholder', audit.placeholderOnly], ['below 24 px and crowded', audit.smallTargets]]
    .filter(([, list]) => list.length).map(([what, list]) => `${what}: ${list.join('; ')}`)
  if (access.length) return `${name}: ${access.join(' | ')}`
  if (UPDATE) { writeFileSync(join(OUT, `${name}.png`), png); return null }
  const file = join(BASELINES, `${name}.png`)
  if (!existsSync(file)) { writeFileSync(join(OUT, `${name}.png`), png); return `${name}: no baseline (new image saved)` }
  const r = compare(decode(readFileSync(file)), decode(png))
  if (r.same) return null
  writeFileSync(join(OUT, `${name}.png`), png)
  if (r.diff) writeFileSync(join(OUT, `${name}.diff.png`), encode(r.diff))
  return `${name}: ${r.reason ?? `${r.changed} of ${r.total} pixels differ`}`
}

/** Sets the theme the way the app stores it, and reloads on the Prompts page. */
async function theme(app, mode) {
  await app.go('Prompts')
  await app.run(`localStorage.setItem('promptpro-theme', arguments[0]); location.reload(); return true`, mode)
  await app.waitFor(`${mode} theme`, `return document.querySelector('nav[aria-label="Main"]') && document.documentElement.classList.contains('dark') === (arguments[0] === 'dark')`, mode)
}

/** Fills the app with sample data through the same backend commands the screens use. */
async function seed(app) {
  const contexts = (await app.ipc('get_contexts')).ok
  const contextId = contexts[0].id
  const prompts = [
    ['Review this pull request for bugs and unclear naming:\n\n{{clipboard}}', 'Code review'],
    ['Summarise the text below in five bullet points for a busy reader:\n\n{{clipboard}}', 'Writing'],
    ['Explain this error message and suggest the most likely fix:\n\n{{clipboard}}', 'Debugging'],
    ['Write unit tests for this function. Cover the edge cases first.\n\n{{clipboard}}', 'Code review'],
  ]
  // Timestamps have one-second resolution and the Deck and lists sort by them, so each write
  // gets its own second; otherwise ties make the order depend on timing.
  const tick = () => sleep(1100)
  const made = []
  for (const [text, category] of prompts) { made.push((await app.ipc('create_prompt', { input: { text, category, contextId } })).ok); await tick() }
  await app.ipc('toggle_favorite', { promptId: made[0].id }); await tick()
  const library = (await app.ipc('create_library', { input: { name: 'Code review kit', description: 'Prompts for reviewing pull requests' } })).ok
  await app.ipc('add_prompt_to_library', { libraryId: library.id, promptId: made[0].id })
  await app.ipc('create_experiment', { input: { name: 'Shorter review prompt', description: 'Does a two-line version catch as many bugs?' } })
  await app.ipc('set_scratchpad', { text: 'Release checklist: tests, build, tag, push.' })
  await tick(); await app.ipc('pin_text', { text: 'git push origin main' }); await tick()
  for (const clip of ['TypeError: Cannot read properties of undefined (reading "map")', 'SELECT id, title FROM prompts ORDER BY updated_at DESC;']) {
    writeClipboard(clip)
    await sleep(1500)
  }
}

async function addToQueue(app, texts) {
  for (const t of texts) {
    await app.fill('textarea[placeholder^="Type or paste"]', t)
    await app.clickButton('Add to queue')
  }
}

test('visual: every page, empty, in dark and light', async () => {
  resetData()
  const app = await launch()
  const failures = []
  try {
    await app.resize(1280, 800)
    for (const mode of THEMES) {
      await theme(app, mode)
      for (const page of PAGES) {
        await app.go(page)
        failures.push(await shot(app, `page-${slug(page)}--empty--${mode}`))
      }
    }
  } finally {
    await app.quit()
  }
  assert.deepEqual(failures.filter(Boolean), [])
})

test('visual: every page and overlay, filled, in dark and light', async () => {
  resetData()
  const app = await launch()
  const failures = []
  try {
    await app.resize(1280, 800)
    await seed(app)
    for (const mode of THEMES) {
      await theme(app, mode)
      for (const page of PAGES) {
        await app.go(page)
        // The queue outlives the reload that sets the second theme.
        if (page === 'Clip queue' && mode === THEMES[0]) await addToQueue(app, ['npm test', 'npm run build', 'git tag v1.0.0'])
        if (page === 'Text inspector') await app.fill('textarea[placeholder^="Paste or type"]', 'deploy notes\nregion=eu-west-1\nregion=eu-west-1\nexport AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE')
        failures.push(await shot(app, `page-${slug(page)}--filled--${mode}`))
        failures.push(await fullShot(app, `page-${slug(page)}--filled-full--${mode}`))
        if (page === 'Settings' && mode === 'dark') {
          // Keyboard focus: the ring a keyboard user sees on the first button.
          await app.run(`document.querySelector('main button').focus(); return true`)
          failures.push(await shot(app, 'page-settings--focus--dark', { blur: false }))
        }
      }
      await app.go('Prompts')
      await app.clickButton('New')
      failures.push(await shot(app, `editor-new--filled--${mode}`))
      await app.clickText('Explain this error message')
      await app.clickButton('Live Preview')
      failures.push(await shot(app, `editor-live-preview--filled--${mode}`))
      await app.press('body', 'k', { ctrlKey: true })
      await app.find('input[placeholder^="Type a command"]')
      failures.push(await shot(app, `palette--filled--${mode}`, { blur: false }))
      await app.press('input[placeholder^="Type a command"]', 'Escape')
    }
  } finally {
    await app.quit()
  }
  assert.deepEqual(failures.filter(Boolean), [])
})

test('visual: the Command Deck, filled, in dark and light', async () => {
  // Uses the data the previous test stored. The Deck window is created once and then hidden and shown
  // again, so the second theme checks that a theme chosen in the main window reaches a Deck that exists.
  const app = await launch()
  const failures = []
  const SEARCH = 'input[aria-label="Search prompts"]'
  try {
    const [main] = await app.windows()
    let deck
    for (const mode of THEMES) {
      await app.switchTo(main)
      await theme(app, mode)
      const known = await app.windows()
      assert.equal(openAgain('--deck'), 0, 'promptpro --deck exits 0')
      if (deck) await app.switchTo(deck)
      else deck = await app.switchToNew(known)
      await app.find(SEARCH)
      await app.waitFor(`the Deck in the ${mode} theme`, `return document.documentElement.classList.contains('dark') === (arguments[0] === 'dark')`, mode)
      failures.push(await shot(app, `deck--filled--${mode}`, { blur: false }))
      await app.press(SEARCH, 'Escape')
    }
  } finally {
    await app.quit()
  }
  assert.deepEqual(failures.filter(Boolean), [])
})

test('visual: every page at phone width, filled, dark', async () => {
  // Uses the data the filled test stored; the clip queue itself is not kept between launches.
  const app = await launch()
  const failures = []
  try {
    await theme(app, 'dark')
    await app.resize(390, 844)
    await app.waitFor('phone width', 'return window.innerWidth <= 420')
    await app.clickCss('button[aria-label="Menu"]')
    failures.push(await shot(app, 'phone-menu--filled--dark'))
    for (const page of PAGES) {
      await app.go(page)
      failures.push(await shot(app, `phone-${slug(page)}--filled--dark`))
      failures.push(await fullShot(app, `phone-${slug(page)}--filled-full--dark`))
      if (page !== PAGES.at(-1)) await app.clickCss('button[aria-label="Menu"]')
    }
  } finally {
    await app.quit()
  }
  assert.deepEqual(failures.filter(Boolean), [])
})
