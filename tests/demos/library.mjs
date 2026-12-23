// The README's demo: a prompt saved in the extension's side panel is found in the desktop app.
//   tests/demos/run.sh library.mjs     writes /out/demo.raw.mkv, /out/demo.json and /out/demo.gif
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import * as s from './stage.mjs'
import { shop } from './shop.mjs'

const PROMPT = 'Draft a polite reply that says no and offers one alternative.'
const site = await shop(), app = await s.startApp()
site.repair(['pay', 'picture', 'chat']) // the page's planted faults belong to the other videos
let code = 0
try {
  await app.app.run(`localStorage.setItem('promptpro-theme', 'dark'); location.reload(); return true`)
  await app.app.waitFor('the dark theme', `return document.documentElement.classList.contains('dark') && !!document.querySelector('nav[aria-label="Main"]')`)
  s.minimize('PromptPro')
  const b = await s.chrome(site.url)
  await b.target('/checkout'); await s.sleep(1500)
  await s.click(s.ICON, 150)
  const conn = await b.target('/sidepanel/'); await s.sleep(1500)
  const side = s.frame(conn, await s.origin(conn, [1700, 500]))
  await side.until(`document.querySelectorAll('.prompt-card').length >= 4`, 'the library in the side panel')
  await s.move([1000, 700], 100)
  const r = await s.record('/out/demo')
  try {
    await r.say('Write a prompt in the side panel while you browse.', { hold: 900 })
    await side.click('#btn-new-prompt'); await s.sleep(500)
    await side.click('#edit-prompt-text', 400); s.typeText(PROMPT); await s.sleep(300)
    await side.click('#edit-prompt-category', 400); s.key('ctrl+a'); s.typeText('Writing'); s.key('Escape'); await s.sleep(300)
    if (!await side.value(`document.getElementById('edit-modal').style.display !== 'none'`)) throw new Error('the form closed before saving')
    await side.click('#edit-modal-save', 500)
    await side.until(`[...document.querySelectorAll('.prompt-card')].some(c => c.innerText.includes('polite reply'))`, 'the saved prompt'); await s.sleep(1500)
    await r.say('It is already in the desktop app, in the same library.', { hold: 300 })
    s.showApp(60, 130, 1280, 820)
    await app.app.waitFor('the prompt in the app', `return document.body.innerText.includes('Draft a polite reply')`); await s.sleep(1300)
    const [cx, cy] = await app.app.run(`const r = document.querySelector('[aria-label="Search prompts"]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]`)
    const id = execFileSync('xdotool', ['search', '--name', '^PromptPro$'], { encoding: 'utf8' }).trim().split('\n').pop()
    // xwininfo, not xdotool: xdotool counts the window's title bar twice.
    const info = execFileSync('xwininfo', ['-id', id], { encoding: 'utf8' }), left = +info.match(/Absolute upper-left X:\s+(-?\d+)/)[1], top = +info.match(/Absolute upper-left Y:\s+(-?\d+)/)[1]
    await s.click([Math.round(left + cx), Math.round(top + cy)]); s.typeText('polite')
    await app.app.waitFor('the search', `return document.querySelector('[aria-label="Search prompts"]').value === 'polite'`)
    await s.sleep(2600)
  } catch (e) { code = 1; console.log(e.stack); s.shot('/out/demo-failed.png') }
  await r.stop(); b.close()
} catch (e) { code = 1; console.log(e.stack); s.shot('/out/demo-failed.png') }
await app.stop(); site.close()
if (code) process.exit(code)

// The texts go in a band under the recording, so that they cover nothing. The recording is not cut or sped up.
const { notes } = JSON.parse(readFileSync('/out/demo.json', 'utf8'))
notes.forEach((n, i) => {
  writeFileSync(`/tmp/t${i}.html`, `<!doctype html><meta charset="utf-8"><style>*{margin:0}body{width:1920px;height:120px;display:grid;place-items:center;background:#0b0d17;color:#fff;font:600 46px Inter,sans-serif}</style>${n.text}`)
  execFileSync('demo-chromium', ['--headless', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1920,120', `--screenshot=/tmp/t${i}.png`, `file:///tmp/t${i}.html`], { stdio: 'ignore' })
})
const start = 1, split = notes[1].from - start
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', `${start}`, '-i', '/out/demo.raw.mkv', '-i', '/tmp/t0.png', '-i', '/tmp/t1.png', '-filter_complex',
  `[0:v]fps=10,pad=1920:1200:0:0:0x0b0d17[p];[p][1:v]overlay=0:1080:enable='lt(t,${split})'[q];[q][2:v]overlay=0:1080:enable='gte(t,${split})',scale=1200:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[c];[b][c]paletteuse=dither=none:diff_mode=rectangle`,
  '/out/demo.gif'], { stdio: 'inherit' })
