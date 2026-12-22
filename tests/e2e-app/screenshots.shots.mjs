// Screenshot suite: every screen of the real, built app, filled with a demo library, in light and dark.
// Each screen is saved plain and annotated: numbered markers on the controls it points out and a key
// that says what they do, in the manual's words. Not part of the gate; run it with
//   E2E_FILES=tests/e2e-app/screenshots.shots.mjs E2E_SCALE=2 E2E_ARTIFACTS=<dir> ci/e2e/run.sh . <commit>
// The images land in <dir>/screenshots. A marker whose control cannot be found fails the run.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, openAgain, resetData, startDriver, stopDriver } from './app.mjs'
import { FIND, OUT, STILL, THEMES, annotate } from './screenshots.render.mjs'
import { SHOTS, DECK_SHOTS } from './screenshots.notes.mjs'
import { seed } from './screenshots.seed.mjs'

before(startDriver)
after(stopDriver)

const sleep = ms => new Promise(r => setTimeout(r, ms))

async function theme(app, mode) {
  await app.go('Prompts')
  await app.run(`localStorage.setItem('promptpro-theme', arguments[0]); location.reload(); return true`, mode)
  await app.waitFor(`${mode} theme`, `return document.querySelector('nav[aria-label="Main"]') && document.documentElement.classList.contains('dark') === (arguments[0] === 'dark')`, mode)
}

/** Captures the screen the shot describes, plain and annotated, in one theme. */
async function capture(app, shot, mode) {
  await app.run(STILL, !shot.keepFocus, !shot.keepScroll)
  await sleep(500)
  const png = await app.screenshot()
  const size = await app.run('return [innerWidth, innerHeight]')
  const boxes = await app.run(FIND, shot.notes.map(n => n.at))
  const missing = boxes.map((b, i) => b.missing && `${shot.name} marker ${i + 1} (${shot.notes[i].title}): ${b.missing}`).filter(Boolean)
  assert.deepEqual(missing, [], 'every marker finds its control')
  mkdirSync(OUT, { recursive: true })
  writeFileSync(join(OUT, `${shot.name}--${mode}.png`), png)
  annotate(png, boxes, { ...shot, size }, mode, join(OUT, `${shot.name}--${mode}--annotated.png`))
}

test('screenshots: every page and overlay of the main window, light and dark', async () => {
  resetData()
  const app = await launch()
  try {
    await app.resize(1280, 820)
    await seed(app)
    for (const mode of THEMES) {
      await theme(app, mode)
      for (const shot of SHOTS) {
        await shot.setup(app)
        await capture(app, shot, mode)
        if (shot.teardown) await shot.teardown(app)
      }
    }
  } finally {
    await app.quit()
  }
})

test('screenshots: the Command Deck, light and dark', async () => {
  const app = await launch()
  try {
    const [main] = await app.windows()
    let deck
    for (const mode of THEMES) {
      await app.switchTo(main)
      await theme(app, mode)
      for (const shot of DECK_SHOTS) {
        const known = await app.windows()
        assert.equal(openAgain('--deck'), 0, 'promptpro --deck exits 0')
        if (deck) await app.switchTo(deck)
        else deck = await app.switchToNew(known)
        await app.find('input[aria-label="Search prompts"]')
        await app.waitFor(`the Deck in the ${mode} theme`, `return document.documentElement.classList.contains('dark') === (arguments[0] === 'dark')`, mode)
        await shot.setup(app)
        await capture(app, shot, mode)
        await app.press('body', 'Escape')
        await sleep(300)
      }
    }
  } finally {
    await app.quit()
  }
})
