// Puts the texts, outlines, title and end card on a recording: node render.mjs <name> <title> <subtitle> [centre of the texts]
// Reads /out/<name>.raw.mkv and .json, writes /out/<name>.mp4. The recording itself is not cut or sped up.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
const [name, title, subtitle, centre = '725'] = process.argv.slice(2)
const { length, notes } = JSON.parse(readFileSync(`/out/${name}.json`, 'utf8'))
const dir = `/tmp/${name}`; mkdirSync(dir, { recursive: true })
const text = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
const FONT = `*{margin:0;box-sizing:border-box}html,body{width:1920px;height:1080px;overflow:hidden;font-family:Inter,sans-serif}`
const png = (file, css, body, clear = true) => {
  writeFileSync(`${dir}/${file}.html`, `<!doctype html><meta charset="utf-8"><style>${FONT}${css}</style>${body}`)
  execFileSync('demo-chromium', ['--headless', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', ...(clear ? ['--default-background-color=00000000'] : []), '--window-size=1920,1080', `--screenshot=${dir}/${file}.png`, `file://${dir}/${file}.html`], { stdio: 'ignore' })
}
notes.forEach((n, i) => {
  const b = n.box && [n.box[0] - 7, n.box[1] - 7, n.box[2] + 14, n.box[3] + 14]
  png(`n${i}`, `.t{position:absolute;left:${centre}px;top:548px;transform:translateX(-50%);white-space:nowrap;padding:18px 34px;border-radius:16px;background:#4f46e5;color:#fff;font-weight:600;font-size:36px;box-shadow:0 10px 34px #000a}
    .b{position:absolute;border:4px solid #a5b4fc;border-radius:14px;box-shadow:0 0 0 3px #4f46e566,0 0 26px #818cf899}`,
  `${b ? `<div class="b" style="left:${b[0]}px;top:${b[1]}px;width:${b[2]}px;height:${Math.min(b[3], 1074 - b[1])}px"></div>` : ''}<div class="t">${text(n.text)}</div>`)
})
const logo = readFileSync('/src/chrome-extension/icons/128x128.png').toString('base64')
const CARD = `body{background:radial-gradient(circle at 50% 35%,#1b1f3a,#0b0d17 70%);color:#fff;display:grid;place-content:center;justify-items:center;text-align:center}img{width:128px;margin-bottom:36px}h1{font-size:78px;letter-spacing:-1.5px}p{font-size:36px;color:#c7d2fe;margin-top:22px}small{font-size:28px;color:#94a3b8;margin-top:46px}`
const card = (file, big, small, foot = '') => png(file, CARD, `<img src="data:image/png;base64,${logo}"><h1>${text(big)}</h1><p>${text(small)}</p>${foot && `<small>${text(foot)}</small>`}`, false)
card('title', title, subtitle)
card('end', 'PromptPro in your DevTools', 'For Chrome and Firefox', 'github.com/jacob-adm/promptpro')
const HEAD = 2.4, TAIL = 3, SKIP = 1, D = 0.35, main = length - SKIP
const inputs = ['-loop', '1', '-framerate', '30', '-t', `${HEAD}`, '-i', `${dir}/title.png`, '-ss', `${SKIP}`, '-i', `/out/${name}.raw.mkv`, '-loop', '1', '-framerate', '30', '-t', `${TAIL}`, '-i', `${dir}/end.png`]
notes.forEach((n, i) => inputs.push('-loop', '1', '-framerate', '30', '-t', `${(n.to - n.from).toFixed(3)}`, '-i', `${dir}/n${i}.png`))
let chain = `[1:v]fps=30,trim=0:${main},setpts=PTS-STARTPTS,format=yuv420p[v0];`
notes.forEach((n, i) => {
  const a = Math.max(0, n.from - SKIP), z = n.to - SKIP
  chain += `[${i + 3}:v]format=rgba,fade=in:st=0:d=0.25:alpha=1,fade=out:st=${Math.max(0, z - a - .2)}:d=0.2:alpha=1,setpts=PTS+${a}/TB[o${i}];[v${i}][o${i}]overlay=enable='between(t,${a},${z})':shortest=0:eof_action=pass[v${i + 1}];`
})
const F = 'fps=30,format=yuv420p,settb=AVTB'
chain += `[0:v]${F}[h];[v${notes.length}]${F}[m];[2:v]${F}[e];[h][m]xfade=transition=fade:duration=${D}:offset=${HEAD - D}[hm];[hm][e]xfade=transition=fade:duration=${D}:offset=${HEAD + main - 2 * D}[all]`
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', chain, '-map', '[all]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-map_metadata', '-1', `/out/${name}.mp4`], { stdio: 'inherit' })
console.log(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration,size', '-of', 'csv=p=0', `/out/${name}.mp4`], { encoding: 'utf8' }).trim())
