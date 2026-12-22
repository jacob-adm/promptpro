// Screenshot suite for the command line: the real promptpro-cli, built with the app, run by bash against
// the demo library the app's and the extension's images show. Each scene's commands are run as written
// and their output (standard output and errors, in order) is drawn in a terminal window, light and dark,
// plain and annotated. Only the window is drawn: every line in it is what the commands printed.
// Not part of the gate; run it with
//   E2E_FILES=tests/e2e-app/screenshots.cli.shots.mjs E2E_SCALE=2 E2E_ARTIFACTS=<dir> ci/e2e/run.sh . <commit>
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { launch, resetData, startDriver, stopDriver } from './app.mjs'
import { decode, encode } from './png.mjs'
import { OUT, THEMES, annotate } from './screenshots.render.mjs'
import { seed } from './screenshots.seed.mjs'

before(startDriver)
after(stopDriver)

const CLI = resolve('src-tauri/target/debug/promptpro-cli')
const DEMO = join(homedir(), 'demo')
const WIDTH = 980

// The files the scripts read, made in the demo folder before the scenes run.
const FILES = {
  'follow-ups.sh': `#!/usr/bin/env bash
# One follow-up request per client, ready to paste into any model.
set -euo pipefail
mkdir -p drafts
while IFS=, read -r name topic; do
  promptpro use "follow-up" --set name="$name" --set topic="$topic" > "drafts/$name.txt"
  echo "drafted drafts/$name.txt"
done < clients.csv
`,
  'clients.csv': `Sam,the launch date
Priya,the contract renewal
Lee,next week's workshop
`,
  'summarise.sh': `#!/usr/bin/env bash
# Builds a summary request from a notes file, and stops if the notes hold a secret.
set -euo pipefail
promptpro inspect "$1"
promptpro use "summary" --set audience="the leadership team" < "$1"
`,
  'notes.txt': `Launch moves to March 3.
Support hires two people in January.
The beta survey closes on Friday.
`,
  'deploy-notes.txt': `Deploy notes for the beta.
Upload job key AKIAABCDEFGHIJKLMNOP
Rotate it after the launch.
`,
}

// A marker names a line by the command it is (cmd, counted from 0) or by text it contains (line, the
// nth match); count widens it to the lines below, part to a piece of the line, cols to character columns.
export const CLI_SHOTS = [
  {
    name: 'cli-help',
    title: 'Command line',
    subtitle: 'promptpro-cli comes with the app. Link it as promptpro to type the short name.',
    commands: ['promptpro --help'],
    notes: [
      { at: { line: 'Commands', count: 10 }, title: 'Commands', text: 'List, show and fill your prompts, check text for secrets, or serve them to an AI agent over MCP.' },
      { at: { line: '<prompt> is', count: 2 }, title: 'Name a prompt', text: 'By its id, the start of its id, or words from its first line.' },
      { at: { line: 'read-only here', count: 2 }, title: 'Read-only', text: 'It reads the library the app keeps, open or not, and never writes to it.' },
      { at: { line: 'Exit status' }, title: 'Exit status', text: 'Scripts can rely on it. 0 is done, 1 a secret found, 2 an error.' },
    ],
  },
  {
    name: 'cli-list',
    title: 'List your prompts',
    subtitle: 'promptpro list shows every prompt in your library, favourites first.',
    commands: ['promptpro list', 'promptpro list --category Writing'],
    notes: [
      { at: { line: 'Polite follow-up', cols: [0, 10] }, title: 'Favourite and id', text: 'A star marks a favourite. The start of the id names the prompt in the other commands.' },
      { at: { line: 'Polite follow-up', part: '[name, topic]' }, title: 'What to give', text: 'The blanks to fill when you use it, and clipboard for text you pipe in.' },
      { at: { cmd: 1 }, title: 'Narrow the list', text: '--category, --search and --favorites show only the prompts you want.' },
    ],
  },
  {
    name: 'cli-show',
    title: 'Show a prompt',
    subtitle: 'promptpro show prints a prompt and the blanks it asks for.',
    commands: ['promptpro show "follow-up"'],
    notes: [
      { at: { cmd: 0, part: '"follow-up"' }, title: 'Words, not ids', text: 'Words from the first line are enough to find the prompt.' },
      { at: { line: 'blanks', count: 2 }, title: 'Blanks', text: 'Each blank, with its default and the values it allows when it has them.' },
      { at: { line: 'Write a short, friendly' }, title: 'The prompt', text: 'The whole text, as saved in PromptPro.' },
    ],
  },
  {
    name: 'cli-use',
    title: 'Fill a prompt',
    subtitle: 'promptpro use fills the blanks and prints only the finished text, so it pipes into any program.',
    commands: [
      'promptpro use "follow-up" --set name=Sam --set topic="the launch date"',
      'promptpro use "follow-up" --set name=Sam',
      'echo "Fix the crash when the inbox is empty" | promptpro use "commit message"',
    ],
    notes: [
      { at: { cmd: 0, part: '--set name=Sam --set topic="the launch date"' }, title: 'Give the values', text: '--set gives each blank its value.' },
      { at: { line: 'email to Sam about the launch date' }, title: 'The finished text', text: 'Nothing else is printed, so the text can go straight to a model or a file.' },
      { at: { line: 'promptpro: missing' }, title: 'A value missing', text: 'It names what is missing, prints no text and exits with status 2.' },
      { at: { cmd: 2 }, title: 'Piped text', text: 'Text piped in fills the clipboard blank.' },
    ],
  },
  {
    name: 'cli-script',
    title: 'Use it in a script',
    subtitle: 'A script fills one prompt for every row of a file. Change the prompt in the app and the script follows.',
    commands: ['cat follow-ups.sh', 'cat clients.csv', './follow-ups.sh', 'cat drafts/Priya.txt'],
    notes: [
      { at: { line: 'promptpro use "follow-up"' }, title: 'One prompt, filled per row', text: 'The prompt from your library, with a name and a topic from each line of the file.' },
      { at: { line: 'Sam,the launch date', count: 3 }, title: 'The rows', text: 'One client per line, a name and a topic.' },
      { at: { line: 'drafted drafts/Sam.txt', count: 3 }, title: 'One file each', text: 'The script saves a finished prompt per client.' },
      { at: { line: 'email to Priya' }, title: 'Ready to send', text: 'Paste it into any model, or pipe it to one.' },
    ],
  },
  {
    name: 'cli-guard',
    title: 'Keep secrets out of a script',
    subtitle: "promptpro inspect checks text with the app's secret rules, so a script can stop before a secret leaves.",
    commands: ['cat summarise.sh', './summarise.sh notes.txt', './summarise.sh deploy-notes.txt; echo "exit status $?"'],
    notes: [
      { at: { line: 'promptpro inspect "$1"' }, title: 'Check first', text: 'The notes are checked before anything is filled.' },
      { at: { line: 'five bullet points for the leadership team' }, title: 'Clean notes', text: 'No secret, so the summary prompt is filled with the notes.' },
      { at: { line: 'Looks like a secret' }, title: 'A key in the notes', text: 'inspect names the kind of secret and its line, and never prints the secret.' },
      { at: { line: 'exit status 1' }, title: 'The script stops', text: 'inspect exits 1 and set -e ends the script, so no prompt is made from those notes.' },
    ],
  },
]

/** Runs a scene's commands in the demo folder, each as bash runs it, and returns the lines to draw. */
function play(shot, bin) {
  const lines = []
  for (const command of shot.commands) {
    lines.push({ kind: 'cmd', text: command })
    const r = spawnSync('bash', ['-c', `${command} 2>&1`], { cwd: DEMO, encoding: 'utf8', input: '', timeout: 20000,
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } })
    assert.ok(!r.error, `${shot.name}: ${command}: ${r.error?.message}`)
    for (const text of r.stdout.replace(/\n$/, '').split('\n')) lines.push({ kind: text.startsWith('promptpro:') ? 'err' : 'out', text })
  }
  return lines
}

/** Which line, and which part of it, each marker points at; fails when its text is not in the output. */
function place(shot, lines) {
  return shot.notes.map(({ at }, k) => {
    let i
    if (at.cmd !== undefined) i = lines.map((l, j) => [l, j]).filter(([l]) => l.kind === 'cmd')[at.cmd]?.[1]
    else i = lines.map((l, j) => [l, j]).filter(([l]) => l.text.includes(at.line))[at.nth ?? 0]?.[1]
    assert.ok(i !== undefined, `${shot.name}: marker ${k + 1} ${JSON.stringify(at)} is not in the output:\n${lines.map(l => l.text).join('\n')}`)
    let range = null
    if (at.cols) range = [at.cols[0], at.cols[0] + at.cols[1]]
    if (at.part) {
      const from = lines[i].text.indexOf(at.part)
      assert.ok(from >= 0, `${shot.name}: marker ${k + 1}: ${JSON.stringify(at.part)} is not in ${JSON.stringify(lines[i].text)}`)
      range = [from, from + at.part.length]
    }
    // The number goes where the line has room: after the box when nothing follows it, else before it.
    const side = !range || range[1] >= lines[i].text.length ? 'right' : 'left'
    return { k, first: i, last: i + (at.count ?? 1) - 1, range, side }
  })
}

const PALETTE = {
  light: { bg: '#fbfbfd', bar: '#eceef3', barText: '#5b6172', rule: '#dcdfe7', fg: '#1f2330', cmd: '#0b5cad', dollar: '#5b6172', err: '#b54708' },
  dark: { bg: '#10131a', bar: '#1b1f29', barText: '#9aa1b2', rule: '#262b37', fg: '#d7dbe3', cmd: '#7cc4ff', dollar: '#8b93a5', err: '#f5a35c' },
}

function page(lines, marks, mode) {
  const c = PALETTE[mode]
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const body = lines.map((l, i) => {
    const whole = marks.filter(m => !m.range && i >= m.first && i <= m.last).map(m => m.k)
    const parts = marks.filter(m => m.range && m.first === i).sort((a, b) => a.range[0] - b.range[0])
    let html = '', at = 0
    for (const m of parts) {
      html += esc(l.text.slice(at, m.range[0])) + `<span data-k="${m.k}">${esc(l.text.slice(...m.range))}</span>`
      at = m.range[1]
    }
    html += esc(l.text.slice(at))
    const text = `<span${whole.length ? ` data-k="${whole.join(' ')}"` : ''}>${html}</span>`
    return `<div class="ln ${l.kind}">${l.kind === 'cmd' ? '<b>$ </b>' : ''}${text}</div>`
  }).join('') + '<div class="ln cmd"><b>$ </b><i></i></div>'
  return `<!doctype html><meta charset="utf-8"><style>
    *{box-sizing:border-box;margin:0}
    html,body{background:${c.bg}}
    body{width:${WIDTH}px}
    .bar{height:34px;display:flex;align-items:center;justify-content:center;font:600 12px/1 'DejaVu Sans',sans-serif;color:${c.barText};background:${c.bar};border-bottom:1px solid ${c.rule}}
    .term{padding:14px 20px 18px;font:14px/21px 'DejaVu Sans Mono',monospace;color:${c.fg}}
    .ln{min-height:21px;white-space:pre-wrap;word-break:break-all}
    .cmd{color:${c.cmd}} .cmd b{color:${c.dollar};font-weight:400}
    .err{color:${c.err}}
    i{display:inline-block;width:9px;height:17px;vertical-align:-3px;background:${c.dollar}}
  </style><body><div class="bar">bash — ~/demo</div><div class="term">${body}</div>
  <script>
    const boxes = ${JSON.stringify(marks.map(m => m.k))}.map(k => {
      const rs = [...document.querySelectorAll('[data-k]')].filter(e => e.dataset.k.split(' ').includes(String(k))).flatMap(e => [...e.getClientRects()])
      const x = Math.min(...rs.map(r => r.left)), y = Math.min(...rs.map(r => r.top))
      return { x, y, w: Math.max(...rs.map(r => r.right)) - x, h: Math.max(...rs.map(r => r.bottom)) - y }
    })
    document.body.dataset.boxes = JSON.stringify(boxes)
    document.body.dataset.height = String(Math.ceil(document.body.getBoundingClientRect().height))
  </script>`
}

function chromium(args) {
  const r = spawnSync('e2e-chromium', ['--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--hide-scrollbars',
    '--user-data-dir=/tmp/shots-cli-chromium', ...args], { encoding: 'utf8', timeout: 120000, env: { PATH: process.env.PATH, HOME: '/tmp' } })
  assert.ok(r.status === 0, `chromium ${args.join(' ')}: ${r.error ?? r.stderr.slice(-800)}`)
  return r.stdout
}

/** Draws the scene, measures its markers and saves it plain and annotated. */
function draw(shot, lines, mode) {
  const marks = place(shot, lines)
  const file = `/tmp/shots-cli-${shot.name}-${mode}.html`
  writeFileSync(file, page(lines, marks, mode))
  const dom = chromium([`--window-size=${WIDTH},2000`, '--dump-dom', `file://${file}`])
  const height = Number(dom.match(/data-height="(\d+)"/)?.[1])
  const boxes = JSON.parse(dom.match(/data-boxes="([^"]*)"/)?.[1].replace(/&quot;/g, '"') ?? 'null')
  assert.ok(height > 0 && Array.isArray(boxes), `${shot.name}: could not measure the page`)
  for (const [i, b] of boxes.entries()) assert.ok(b.w > 0 && b.h > 0, `${shot.name}: marker ${i + 1} has no size`)
  for (const [i, b] of boxes.entries()) b.side = marks[i].side
  const plain = join(OUT, `${shot.name}--${mode}.png`)
  rmSync(plain, { force: true })
  // Headless Chromium paints less of the page than the window it is given (the last lines came out blank), so
  // the window is taller and the image is cut to the page.
  chromium(['--force-device-scale-factor=2', `--window-size=${WIDTH},${height + 300}`, `--screenshot=${plain}`, `file://${file}`])
  const full = decode(readFileSync(plain))
  assert.ok(full.height >= height * 2, `${shot.name}: the capture is ${full.height} pixels tall, under the page's ${height * 2}`)
  writeFileSync(plain, encode({ width: full.width, height: height * 2, rgba: Buffer.from(full.rgba.subarray(0, full.width * 4 * height * 2)) }))
  const png = readFileSync(plain)
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [WIDTH * 2, height * 2], `${shot.name}: the image's size in pixels`)
  annotate(png, boxes, { ...shot, size: [WIDTH, height] }, mode, join(OUT, `${shot.name}--${mode}--annotated.png`))
}

test('screenshots: the command line on the demo library, light and dark', async () => {
  for (const s of CLI_SHOTS) {
    for (const t of [s.title, s.subtitle, ...s.notes.flatMap(n => [n.title, n.text])]) assert.ok(!t.includes(':'), `${s.name}: a colon in ${JSON.stringify(t)}`)
    for (const n of s.notes) assert.ok(n.text.length <= 110, `${s.name}: ${n.title} is ${n.text.length} characters`)
  }
  assert.ok(existsSync(CLI), `no command line program at ${CLI}`)
  resetData()
  const app = await launch()
  try {
    await seed(app)
  } finally {
    await app.quit()
  }
  // As the manual sets it up: the program linked as promptpro on the PATH.
  const bin = join(homedir(), '.local/bin')
  mkdirSync(bin, { recursive: true })
  rmSync(join(bin, 'promptpro'), { force: true })
  symlinkSync(CLI, join(bin, 'promptpro'))
  rmSync(DEMO, { recursive: true, force: true })
  mkdirSync(DEMO, { recursive: true })
  for (const [name, text] of Object.entries(FILES)) {
    writeFileSync(join(DEMO, name), text)
    if (name.endsWith('.sh')) chmodSync(join(DEMO, name), 0o755)
  }
  mkdirSync(OUT, { recursive: true })
  for (const shot of CLI_SHOTS) {
    const lines = play(shot, bin)
    for (const mode of THEMES) draw(shot, lines, mode)
  }
})
