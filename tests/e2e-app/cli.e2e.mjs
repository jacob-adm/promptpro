// The command line program changing the library of the running app: each change shows in the app, and
// the app can undo it.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { launch, resetData, startDriver, stopDriver, writeClipboard } from './app.mjs'

before(startDriver)
after(stopDriver)

const BIN = resolve(process.env.PROMPTPRO_BIN ?? 'src-tauri/target/debug/prompt-pro')
const env = { ...process.env }
delete env.PROMPTPRO_DB_PATH // the program finds the library where the app keeps it

function cli(args, input = '') {
  const out = spawnSync(join(dirname(BIN), 'promptpro-cli'), args, { env, input, timeout: 15000 })
  assert.equal(out.status, 0, `promptpro ${args.join(' ')}: ${out.stderr}`)
  return out.stdout.toString().trim()
}

test('W-133 From a terminal, add, edit, favourite and delete a prompt; the open app shows each change and can undo it', async () => {
  resetData()
  const first = `Added from a script ${Date.now()}`
  const second = `Edited from a script ${Date.now()}`
  const app = await launch()
  // Switching to the app's window reloads the list.
  const refocus = () => app.run(`window.dispatchEvent(new Event('focus'))`)
  try {
    await app.seeText('No prompts found')
    const id = cli(['add', '--category', 'Scripts'], `${first}\n`)
    await refocus()
    await app.seeText(first)

    cli(['edit', id], second)
    cli(['favorite', id])
    await refocus()
    await app.seeText(second)
    await app.clickButton('Favorites')
    await app.seeText(second)
    await app.clickText(second)
    await app.clickText('History (1)')
    await app.seeText(first)

    cli(['delete', id])
    await refocus()
    await app.clickText('Recently deleted (1)')
    await app.clickButton('Restore')
    await app.waitFor('the prompt is back in the list', `return [...document.querySelectorAll('div')].some(d => d.querySelector('button[aria-label="Delete this prompt"]') && d.innerText.includes(arguments[0]))`, second)
    assert.equal(JSON.parse(cli(['show', id, '--json'])).text, second)
  } finally {
    await app.quit()
  }
})

test('W-157 While the app is open, a prompt added, moved, edited or deleted from a terminal shows without a click, and unsaved text is kept', async () => {
  resetData()
  const stamp = Date.now()
  const app = await launch()
  // Nothing here gives the window the focus.
  const inList = text => app.waitFor(`the list shows ${text}`, `return [...document.querySelectorAll('div')].some(d => d.querySelector('button[aria-label="Delete this prompt"]') && d.innerText.includes(arguments[0]))`, text)
  const editorHolds = text => app.waitFor(`the editor holds ${text}`, `return document.getElementById('prompt-main-textarea').value === arguments[0]`, text)
  try {
    await app.seeText('No prompts found')
    const id = cli(['add', '--category', 'To test'], `Card ${stamp}\n`)
    await inList(`Card ${stamp}`)
    cli(['edit', id, '--category', 'To fix'])
    await inList('To fix')

    await app.clickText(`Card ${stamp}`)
    await editorHolds(`Card ${stamp}`)
    cli(['edit', id], `Card ${stamp} fixed`)
    await editorHolds(`Card ${stamp} fixed`)

    await app.run(`const t = document.getElementById('prompt-main-textarea')
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, 'typed and not saved')
      t.dispatchEvent(new Event('input', { bubbles: true }))`)
    cli(['edit', id], `Card ${stamp} reviewed`)
    await inList(`Card ${stamp} reviewed`)
    await editorHolds('typed and not saved')
    cli(['delete', id])
    await app.seeText('No prompts found')
    await editorHolds('typed and not saved')
  } finally {
    await app.quit()
  }
})

test('W-144 From a terminal, fill each [POPCLIP] of a prompt with its own file', async () => {
  resetData()
  const app = await launch()
  try {
    await app.seeText('No prompts found')
    const id = cli(['add'], 'Compare [POPCLIP] with {{popclip}}')
    const dir = mkdtempSync(join(tmpdir(), 'clips-'))
    const [old, now] = ['old', 'new'].map(n => { const f = join(dir, `${n}.txt`); writeFileSync(f, `the ${n} text\n`); return f })
    assert.equal(cli(['use', id, '--clip', old, '--clip', now]), 'Compare the old text with the new text')
    assert.equal(cli(['use', id, '--clip', now, '--clip', '-'], 'piped text\n'), 'Compare the new text with piped text')
    const few = spawnSync(join(dirname(BIN), 'promptpro-cli'), ['use', id, '--clip', old], { env, input: '', timeout: 15000 })
    assert.equal(few.status, 2)
    assert.equal(few.stdout.toString(), '')
    assert.match(few.stderr.toString(), /takes 2 clips, and 1 was given\. Give each with --clip FILE, in order/)
  } finally {
    await app.quit()
  }
})

test('W-158 While the app is open, several commands change one prompt at the same moment: one takes it, every added line is kept, and the app shows the result', async () => {
  resetData()
  const card = `Shared card ${Date.now()}`
  const start = (args, input = '') => new Promise((done, failed) => {
    const child = spawn(join(dirname(BIN), 'promptpro-cli'), args, { env, stdio: ['pipe', 'ignore', 'pipe'] })
    let said = ''
    child.stderr.on('data', d => { said += d })
    child.stdin.on('error', () => {}) // a command that reads no text may be gone already
    child.on('error', failed).on('close', status => done({ status, said }))
    child.stdin.end(input)
  })
  const app = await launch()
  try {
    await app.seeText('No prompts found')
    const id = cli(['add', '--category', 'To fix'], card)
    await app.seeText(card)

    const agents = ['One', 'Two', 'Three', 'Four']
    const took = await Promise.all(agents.map(a => start(['edit', id, '--if-category', 'To fix', '--category', `Agent ${a}`])))
    assert.deepEqual(took.map(t => t.status).sort(), [0, 3, 3, 3], JSON.stringify(took))
    const winner = `Agent ${agents[took.findIndex(t => t.status === 0)]}`
    assert.match(took.find(t => t.status === 3).said, new RegExp(`the prompt is in ${winner}, not in To fix`))

    const added = await Promise.all(agents.map(a => start(['edit', id, '-', '--append'], `Line from ${a}`)))
    assert.deepEqual(added.map(t => t.status), [0, 0, 0, 0], JSON.stringify(added))
    const now = JSON.parse(cli(['show', id, '--json']))
    assert.equal(now.category, winner)
    const [first, ...lines] = now.text.split('\n')
    assert.equal(first, card)
    assert.deepEqual(lines.sort(), agents.map(a => `Line from ${a}`).sort())
    await app.seeText(winner)
    await app.clickText(card)
    await app.waitFor('the open prompt has every line', `return [...document.querySelectorAll('textarea')].some(t => arguments[0].every(l => t.value.includes(l)))`, lines)
  } finally {
    await app.quit()
  }
})

test('W-159 While the app is open, create and rename a context, a library and a category from a terminal and put a prompt in them: the app shows each without a click', async () => {
  resetData()
  const card = `Organized card ${Date.now()}`
  const app = await launch()
  // Nothing here gives the window the focus.
  try {
    await app.seeText('No prompts found')
    const id = cli(['add', '--category', 'Coding/Rust'], card)
    await app.seeText(card)

    cli(['context', 'create', 'Client work'])
    const folded = await app.run(`return [...document.querySelectorAll('details')].some(d => !d.open && d.querySelector('summary')?.innerText.trim().toUpperCase() === 'CONTEXTS')`)
    if (folded) await app.clickText('Contexts')
    await app.seeText('Client work')
    cli(['context', 'rename', 'Client work', 'Customers'])
    await app.seeText('Customers')
    cli(['edit', id, '--context', 'Customers'])
    await app.clickButton('Customers')
    await app.seeText(card)

    cli(['category', 'rename', 'Coding', 'Systems'])
    await app.seeText('Systems')
    cli(['context', 'delete', 'Customers', '--yes'])
    await app.waitFor('the context is gone', `return !document.body.innerText.includes('Customers')`)
    await app.seeText(card)

    await app.go('Libraries')
    cli(['library', 'create', 'Review kit'])
    await app.clickText('Review kit')
    await app.seeText('No prompts in this library yet')
    cli(['library', 'add', 'Review kit', id])
    const inLibrary = `const list = document.querySelector('[aria-label="Prompts in this library"]'); return !!list && list.innerText.includes(arguments[0])`
    await app.waitFor('the prompt is in the open library', inLibrary, card)
    cli(['library', 'remove', 'Review kit', id])
    await app.seeText('No prompts in this library yet')
    assert.equal(JSON.parse(cli(['show', id, '--json'])).category, 'Systems/Rust')
  } finally {
    await app.quit()
  }
})

test('W-160 From a terminal, wait for the next prompt in a category and take it: a prompt saved in the open app ends the wait, and the app shows it moved', async () => {
  resetData()
  const card = `Card for an agent ${Date.now()}`
  const app = await launch()
  const waiting = spawn(join(dirname(BIN), 'promptpro-cli'), ['wait', '--category', 'To fix', '--take', 'Agent has it', '--timeout', '60', '--json'], { env, stdio: ['ignore', 'pipe', 'pipe'] })
  let said = ''
  waiting.stdout.on('data', d => { said += d })
  const ended = new Promise(done => waiting.on('close', done))
  try {
    await app.seeText('No prompts found')
    await sleep(1500)
    assert.equal(waiting.exitCode, null, 'it ended before a prompt came')
    await app.clickButton('New')
    await app.fill('#prompt-main-textarea', card)
    await app.replace('#prompt-category', 'To fix')
    await app.clickCss('form button[type="submit"]')
    assert.equal(await ended, 0)
    const got = JSON.parse(said)
    assert.deepEqual([got.text, got.category], [card, 'Agent has it'])
    await app.waitFor('the app shows the card moved', `return [...document.querySelectorAll('div')].some(d => d.querySelector('button[aria-label="Delete this prompt"]') && d.innerText.includes(arguments[0]) && d.innerText.includes('Agent has it'))`, card)
  } finally {
    waiting.kill()
    await app.quit()
  }
})

test('W-161 From a terminal, pin a clip, keep a version with a note, save an Inbox item and back up; the open app shows all four', async () => {
  resetData()
  const pinned = `Pinned from a script ${Date.now()}`
  const copied = `Copied before the script ran ${Date.now()}`
  const app = await launch()
  try {
    await app.go('Inbox')
    writeClipboard(copied)
    await app.seeText(copied)
    await app.go('Clip queue')
    await app.clickButton('Pinned')
    cli(['pin', 'add'], pinned)
    await app.seeText(pinned)

    const id = cli(['inbox', 'save', 'copied before', '--category', 'Scripts'])
    cli(['checkpoint', id, '--note', 'before the rewrite'])
    await app.go('Prompts')
    await app.clickText(copied)
    await app.clickText('History (1)')
    await app.seeText('before the rewrite')

    const file = cli(['backup'])
    await app.go('Settings')
    await app.clickText('Backups (')
    await app.seeText(basename(file))
  } finally {
    await app.quit()
  }
})

test('W-134 An agent given write access adds and edits a prompt; the open app shows it, keeps the text it replaced, and without that access refuses both', async () => {
  resetData()
  const first = `Added by an agent ${Date.now()}`
  const second = `Edited by an agent ${Date.now()}`
  const ask = (args, name, given) => JSON.parse(cli(args, `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: given } })}\n`))
  const app = await launch()
  const refocus = () => app.run(`window.dispatchEvent(new Event('focus'))`)
  try {
    await app.seeText('No prompts found')
    assert.match(ask(['mcp'], 'add_prompt', { text: first }).error.message, /unknown tool/)
    const { id } = ask(['mcp', '--allow-write'], 'add_prompt', { text: first }).result.structuredContent
    await refocus()
    await app.seeText(first)
    assert.match(ask(['mcp'], 'edit_prompt', { prompt: id, text: second }).error.message, /unknown tool/)
    assert.equal(ask(['mcp', '--allow-write'], 'edit_prompt', { prompt: id, text: second }).result.isError, false)
    await refocus()
    await app.clickText(second)
    await app.clickText('History (1)')
    await app.seeText(first)
    await app.seeText('Before an agent changed it')
  } finally {
    await app.quit()
  }
})

test('W-135 From a terminal, compare and restore an earlier version, and bring back a deleted prompt; the open app shows each', async () => {
  resetData()
  const first = `First wording ${Date.now()}`
  const second = `Second wording ${Date.now()}`
  const app = await launch()
  const refocus = () => app.run(`window.dispatchEvent(new Event('focus'))`)
  try {
    await app.seeText('No prompts found')
    const id = cli(['add'], first)
    cli(['edit', id], second)
    assert.equal(cli(['history', id, '--diff', '1']), `- ${first}\n+ ${second}`)
    cli(['restore', id, '1'])
    await refocus()
    await app.clickText(first)
    await app.clickText('History (2)')
    await app.seeText(second)

    cli(['delete', id])
    assert.match(cli(['history', '--deleted']), new RegExp(first))
    await refocus()
    await app.clickText('Recently deleted (1)')
    cli(['restore', '--deleted', 'first wording'])
    await refocus()
    await app.waitFor('the prompt is back in the list', `return [...document.querySelectorAll('div')].some(d => d.querySelector('button[aria-label="Delete this prompt"]') && d.innerText.includes(arguments[0]))`, first)
  } finally {
    await app.quit()
  }
})

test('W-136 From a terminal, export the library to a file and import it again; the open app shows the prompt that comes back', async () => {
  resetData()
  const text = `Carried over ${Date.now()}`
  const app = await launch()
  try {
    await app.seeText('No prompts found')
    const id = cli(['add'], text)
    const file = cli(['export'])
    cli(['delete', id])
    assert.match(cli(['import', '--dry-run'], file), /Would add/)
    assert.equal(JSON.parse(cli(['list', '--json'])).prompts.length, 0)
    assert.match(cli(['import'], file), /^Added/)
    await app.run(`window.dispatchEvent(new Event('focus'))`)
    await app.clickText(text)
  } finally {
    await app.quit()
  }
})

test('W-137 Press Tab in a terminal to finish a command, a prompt name, a blank or one of its choices', async () => {
  resetData()
  const app = await launch()
  // script gives bash a terminal, so Tab does what it does for a person.
  const shell = spawn('script', ['-qec', 'bash --norc --noprofile -i', '/dev/null'], { env: { ...env, TERM: 'dumb', PATH: `${dirname(BIN)}:${env.PATH}` } })
  let seen = ''
  shell.stdout.on('data', (d) => (seen += d))
  const type = async (keys, shows) => {
    const from = seen.length
    shell.stdin.write(keys)
    for (let i = 0; i < 100 && !seen.slice(from).includes(shows); i++) await sleep(100)
    assert.ok(seen.slice(from).includes(shows), `after ${JSON.stringify(keys)} the terminal shows ${JSON.stringify(seen.slice(from))}, not ${shows}`)
  }
  try {
    await app.seeText('No prompts found')
    cli(['add'], "Don't guess $(whoami)\nAnswer in a {{tone:friendly|formal}} tone.")
    await type('eval "$(promptpro-cli completion bash)"; echo rea""dy\n', 'ready')
    await type('promptpro-cli us\t', 'use ')
    await type('Don\t', String.raw`\ guess\ \$\(whoami\)`)
    await type(' --set to\t', 'ne=')
    await type('for\t', 'mal')
    await type('\n', 'Answer in a formal tone.')
  } finally {
    shell.kill()
    await app.quit()
  }
})

test('W-138 Compare two prompts on a local model in a terminal: pick answers without being told which prompt wrote them, and get a result', async () => {
  resetData()
  // Stands in for Ollama: each prompt gets an answer of its own.
  const asked = []
  const model = createServer((req, res) => {
    let body = ''
    req.on('data', (d) => (body += d))
    req.on('end', () => {
      if (req.url === '/api/show') return res.end('{}')
      asked.push(body)
      res.end(JSON.stringify({ message: { content: body.includes('in one line') ? 'Short answer' : 'Rambling answer' } }))
    })
  })
  await new Promise((r) => model.listen(0, '127.0.0.1', r))
  const dir = mkdtempSync(join(tmpdir(), 'compare-'))
  const files = [1, 2, 3, 4, 5, 6].map((n) => join(dir, `input${n}`))
  files.forEach((f, n) => writeFileSync(f, `text number ${n}`))
  const app = await launch()
  let shell
  try {
    await app.seeText('No prompts found')
    const a = cli(['add'], 'Explain this:\n{{clipboard}}')
    const b = cli(['add'], 'Explain this in one line:\n{{clipboard}}')
    const command = [join(dirname(BIN), 'promptpro-cli'), 'compare', a, b, '--model', 'ollama:tiny', ...files.flatMap((f) => ['--input', f])].join(' ')
    shell = spawn('script', ['-qec', command, '/dev/null'], { env: { ...env, OLLAMA_HOST: `127.0.0.1:${model.address().port}` } })
    let seen = ''
    shell.stdout.on('data', (d) => (seen += d))
    const until = async (done, what) => {
      for (let i = 0; i < 150 && !done(); i++) await sleep(100)
      assert.ok(done(), `${what}; the terminal shows ${seen}`)
    }
    for (let n = 1; n <= 6; n++) {
      await until(() => seen.split('Which is better?').length === n + 1, `question ${n}`)
      const round = seen.slice(seen.lastIndexOf('=== Input'))
      assert.doesNotMatch(seen, /Explain this/, 'the prompts are not named before the last pick')
      shell.stdin.write(round.indexOf('Short') < round.indexOf('Rambling') ? '1\n' : '2\n')
    }
    await until(() => seen.includes('B is better on these inputs'), 'the result')
    assert.match(seen, /A {2}picked 0 of 6 {2}Explain this:[^]*B {2}picked 6 of 6 {2}Explain this in one line:[^]*3\.1% of the time/)
    assert.equal(asked.length, 12)
  } finally {
    shell?.kill()
    model.close()
    await app.quit()
  }
})
