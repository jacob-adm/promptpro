// The command line program changing the library of the running app: each change shows in the app, and
// the app can undo it.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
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
