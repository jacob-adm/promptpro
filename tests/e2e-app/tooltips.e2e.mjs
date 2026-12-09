// The prompt editor's tooltips in the real app: every one appears on hover and on keyboard focus, with
// its text and inside the window, and the Settings switch turns the hover ones off.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch, pressKeys, resetData, startDriver, stopDriver } from './app.mjs'

before(startDriver)
after(stopDriver)

const sleep = ms => new Promise(r => setTimeout(r, ms))

// Every tooltip written in the editor's source, so a new one is checked without editing this test.
const SOURCE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../src/components/PromptEditor.tsx'), 'utf8')
const EXPECTED = [...SOURCE.matchAll(/<Tooltip content="([^"]+)"/g)].map(m => m[1])

const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf'

/** Runs xdotool, which moves the real X pointer and presses real keys under the test display. */
function xdotool(...args) {
  const out = spawnSync('xdotool', args, { encoding: 'utf8' })
  if (out.status !== 0) throw new Error(`xdotool ${args.join(' ')}: ${out.stderr}`)
  return out.stdout
}

/** Where the page's (0, 0) is on the screen: move the real pointer into the window and read where the
 * page saw it. WebKitGTK's WebDriver has no pointer actions, so hovering goes through X. */
async function calibrate(app) {
  await app.run(`window.__tipMouse = null; addEventListener('mousemove', e => { window.__tipMouse = [e.screenX, e.screenY, e.clientX, e.clientY] }, true)`)
  const [w, h] = xdotool('getdisplaygeometry').trim().split(' ').map(Number)
  for (const [px, py] of [[w / 2, h / 2], [w / 2 + 7, h / 2 + 5]]) { // two moves: the first may only enter the window
    xdotool('mousemove', String(Math.round(px)), String(Math.round(py)))
    await sleep(150)
  }
  const seen = await app.run('return window.__tipMouse')
  assert.ok(seen, 'the page never saw the real pointer move')
  const [, , cx, cy] = seen
  const [sx, sy] = xdotool('getmouselocation', '--shell').match(/X=(\d+)\nY=(\d+)/).slice(1).map(Number)
  return { dx: sx - cx, dy: sy - cy }
}

/** Moves the real pointer to the middle of `el`, or with no element to the page's top-left corner,
 * which holds no control with a tooltip. */
async function pointTo(app, at, el) {
  const [cx, cy] = el
    ? await app.run(`const r = arguments[0].getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]`, { [ELEMENT]: el })
    : [1, 1]
  xdotool('mousemove', String(Math.round(at.dx + cx)), String(Math.round(at.dy + cy)))
}
const TIP = `const t = [...document.querySelectorAll('[role="tooltip"]')].find(t => t.getClientRects().length)
  if (!t) return null
  const r = t.getBoundingClientRect()
  return { text: t.innerText.trim(), inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight }`

/** A saved prompt open in the editor, with the Insert list and the live preview open, so every
 * control that has a tooltip is on the page. */
async function openEditor(app) {
  const text = `Tooltip check ${Date.now()}`
  await app.clickButton('New')
  await app.fill('#prompt-main-textarea', text)
  await app.clickCss('form button[type="submit"]')
  await app.seeText(text)
  await app.clickText(text)
  await app.find('#prompt-main-textarea')
  await app.clickText('Insert a variable or code')
}

/** The tooltip shown within `ms`, or null. */
async function tipWithin(app, ms) {
  const end = Date.now() + ms
  for (;;) {
    const tip = await app.run(TIP)
    if (tip || Date.now() > end) return tip
    await sleep(100)
  }
}

/** Hovers each control in the editor in turn and returns the tooltips seen, by text. */
async function hoverEveryControl(app, at, seen = new Map()) {
  const count = await app.run(`document.querySelectorAll('[data-tip-check]').forEach(e => e.removeAttribute('data-tip-check'))
    const els = [...document.querySelectorAll('button, summary, select, input, textarea, a')]
    .filter(e => e.getClientRects().length)
    els.forEach((e, i) => e.setAttribute('data-tip-check', i))
    return els.length`)
  for (let i = 0; i < count; i++) {
    await pointTo(app, at, null)
    await app.waitFor('no tooltip before the next hover', `return !document.querySelector('[role="tooltip"]')`)
    const el = await app.find(`[data-tip-check="${i}"]`)
    await app.run(`arguments[0].scrollIntoView({ block: 'center' })`, { [ELEMENT]: el })
    await sleep(150) // scrolling closes a tooltip; let it settle before the pointer arrives
    await pointTo(app, at, el)
    const tip = await tipWithin(app, 1500)
    if (tip) seen.set(tip.text, tip)
  }
  await pointTo(app, at, null)
  return seen
}

/** Tabs through the editor with the real Tab key and returns the tooltips seen on focus, by text. */
async function tabThroughEditor(app, seen = new Map()) {
  await app.run(`document.activeElement && document.activeElement.blur()`)
  for (let i = 0; i < 150; i++) {
    pressKeys('Tab')
    const tip = await tipWithin(app, 400)
    if (tip) seen.set(tip.text, tip)
  }
  return seen
}

const missing = seen => EXPECTED.filter(t => !seen.has(t))
const outside = seen => [...seen.values()].filter(t => !t.inside).map(t => t.text)

test('W-129 Every prompt editor tooltip appears on hover and on keyboard focus, inside the window', async () => {
  assert.ok(EXPECTED.length >= 19, `found ${EXPECTED.length} tooltips in PromptEditor.tsx`)
  resetData()
  const app = await launch()
  try {
    await openEditor(app)
    const at = await calibrate(app)
    const hovered = await hoverEveryControl(app, at)
    const focused = await tabThroughEditor(app)
    await app.clickButton('Live Preview') // the copy button is on the preview tab
    await hoverEveryControl(app, at, hovered)
    await tabThroughEditor(app, focused)
    assert.deepEqual(missing(hovered), [], 'tooltips that never appeared on hover')
    assert.deepEqual(outside(hovered), [], 'tooltips drawn partly outside the window on hover')
    assert.deepEqual(missing(focused), [], 'tooltips that never appeared on keyboard focus')
    assert.deepEqual(outside(focused), [], 'tooltips drawn partly outside the window on keyboard focus')
  } finally {
    await app.quit()
  }
})

test('W-130 Show tooltips on hover off: hovering shows none, keyboard focus still does', async () => {
  resetData()
  const app = await launch()
  try {
    await app.go('Settings')
    await app.clickCss('#setting-tooltips')
    assert.equal(await app.run(`return document.querySelector('#setting-tooltips').checked`), false)
    await app.go('Prompts')
    await openEditor(app)
    const at = await calibrate(app)
    const close = await app.find('button[aria-label="Close the editor without saving"]')
    await pointTo(app, at, close)
    assert.equal(await tipWithin(app, 1500), null, 'a tooltip appeared on hover with the setting off')
    await pointTo(app, at, null)
    const focused = await tabThroughEditor(app)
    assert.ok(focused.size > 0, 'no tooltip appeared on keyboard focus with the hover setting off')
  } finally {
    await app.quit()
  }
})
