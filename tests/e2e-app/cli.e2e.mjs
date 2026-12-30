// The command line program changing the library of the running app: each change shows in the app, and
// the app can undo it.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { launch, resetData, startDriver, stopDriver } from './app.mjs'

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
