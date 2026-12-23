// The three demo videos. Each scene works on the real page, tab, side panel and app; the texts say what is on the screen.
//   tests/demos/run.sh scenes.mjs find|hand|prove chrome
import * as s from './stage.mjs'
import { firefoxStage } from './firefox.mjs'
import { shop } from './shop.mjs'

const row = n => `(document.querySelectorAll('#site li')[${n}])`
const listed = n => `document.querySelectorAll('#site li').length === ${n} && !document.getElementById('look').disabled`

/** Scrolls the prompt so that the listed faults are in view, and outlines it. */
async function showPrompt(b, r, text, hold = 3800) {
  const box = await b.panel.box('#text')
  await r.say(text, { box, hold: 700 })
  await s.scroll([box[0] + Math.round(box[2] * .6), box[1] + Math.round(box[3] * .6)], 1)
  await s.sleep(hold - 1200)
}

const SCENES = {
  find: { title: 'Find what is wrong on a page', async run({ b, r }) {
    await r.say('Test step: pay for the order.', { hold: 1400 })
    await b.page.click('#pay')
    await b.page.until(`document.getElementById('said').textContent === 'Something went wrong.'`, 'the failed payment')
    await r.say('It fails, and the page does not say why.', { box: await b.page.box('#said') })
    r.hush()
    await b.panel.click('#look'); await b.panel.until(listed(3), 'three causes'); await s.sleep(500)
    r.still(`${b.name}-causes`)
    await r.say('One click lists the likely causes, most likely first.', { box: await b.panel.box('#site') })
    for (const [text, what] of [[/pay/, 'The request that failed, with what the server said.'], [/apply/i, 'A button that nobody can click.'], [/fern/, 'A picture that is missing.']]) {
      const n = await b.panel.value(`[...document.querySelectorAll('#site li')].findIndex(l => ${text}.test(l.textContent))`)
      await r.say(what, { box: await b.panel.box(row(n)) })
    }
    await showPrompt(b, r, 'The bug report is already written, as a prompt.')
  } },
  hand: { title: 'Hand it over', async run({ b, r }) {
    await b.page.click('#pay', 400); await b.page.until(`document.getElementById('said').textContent === 'Something went wrong.'`, 'the failed payment')
    await b.panel.click('#look'); await b.panel.until(listed(3), 'three causes')
    await showPrompt(b, r, 'The test found three faults. The prompt names them.', 3000)
    const n = await b.panel.value(`[...document.querySelectorAll('#site li')].findIndex(l => /fern/.test(l.textContent))`)
    await r.say('Report only what belongs to this bug: untick the rest.', { box: await b.panel.box(row(n)), hold: 1200 })
    await b.panel.click(`(document.querySelectorAll('#site li input')[${n}])`); await b.panel.until(`!/fern/.test(document.getElementById('text').value)`, 'the shorter prompt'); await s.sleep(1300)
    await r.say('Save the report to your library.', { box: await b.panel.box('#save'), hold: 1300 })
    await b.panel.click('#save'); await b.panel.until(`/^Saved to PromptPro/.test(document.getElementById('state').textContent)`, 'the saved prompt')
    const card = `([...document.querySelectorAll('.prompt-card')].find(c => c.innerText.includes('this page')))`
    await b.side.until(`!!${card}`, 'the prompt in the side panel'); await s.sleep(500)
    r.still(`${b.name}-saved`)
    await r.say('There it is, ready to insert into any chat.', { box: await b.side.box(card) })
    await r.say('Or copy it into a ticket or your coding agent.', { box: await b.panel.box('#copy'), hold: 1300 })
    await b.panel.click('#copy'); await s.sleep(1600); r.still(`${b.name}-copied`)
  } },
  prove: { title: 'Prove it is fixed', async run({ b, r, site }) {
    await b.page.click('#pay', 400); await b.page.until(`document.getElementById('said').textContent === 'Something went wrong.'`, 'the failed payment')
    await b.panel.click('#look'); await b.panel.until(listed(3), 'three causes')
    await r.say('First test: three faults.', { box: await b.panel.box('#site') })
    site.repair(['pay', 'picture'])
    await r.say('A new build arrives. Load it and repeat the test step.', { hold: 2600 })
    s.key('F5'); await s.sleep(400)
    await s.sleep(1500); await b.page.click('#pay'); await b.page.until(`/^Paid/.test(document.getElementById('said').textContent)`, 'the payment'); await s.sleep(700)
    await r.say('Check again compares it with the first test.', { box: await b.panel.box('#again'), hold: 1500 })
    await b.panel.click('#again'); await b.panel.until(`!document.getElementById('result-box').hidden && !document.getElementById('look').disabled`, 'the comparison'); await s.sleep(600)
    r.still(`${b.name}-again`)
    console.log(await b.panel.value(`document.getElementById('result').innerText`))
    await r.say('Two are fixed. One is still there.', { box: await b.panel.box('#result-box'), hold: 3600 })
    await showPrompt(b, r, 'The new prompt says what is still open. Send that back.', 4200)
  } },
}

const [name, browser = 'chrome'] = process.argv.slice(2)
const scene = SCENES[name], site = await shop(), app = await s.startApp()
let code = 0
try {
  s.minimize('PromptPro')
  const stage = await (browser === 'firefox' ? firefoxStage : s.chromeStage)(site.url)
  await s.move([960, 600], 100)
  const r = await s.record(`/out/${name}-${browser}`)
  try {
    const b = await stage.open(Object.assign((text, box) => r.say(text, { box, hold: 1500 }), { done: r.hush }))
    r.hush(); await s.sleep(500)
    await scene.run({ b, r, site, app: app.app })
  } catch (e) { code = 1; console.log(e.stack); s.shot(`/out/${name}-${browser}-failed.png`) }
  await r.stop(); stage.close()
} catch (e) { code = 1; console.log(e.stack); s.shot(`/out/${name}-${browser}-failed.png`) }
await app.stop(); site.close(); process.exit(code)
