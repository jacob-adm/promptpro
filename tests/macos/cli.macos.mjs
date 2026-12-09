// The command line program shipped inside the app bundle (Contents/MacOS/promptpro-cli), run against the
// library of a running app: it finds the library where the app keeps it, reads it while the app holds it
// open, and fills, checks and serves prompts. Run by ci/macos/run.sh (PROMPTPRO_APP).
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { join } from 'node:path'

const APP = process.env.PROMPTPRO_APP
const HOME = mkdtempSync('/tmp/ppc-') // short: the app's single-instance socket lives under HOME
const env = { ...process.env, HOME }
delete env.PROMPTPRO_DB_PATH
const LIBRARY = join(HOME, 'Library/Application Support/com.promptpro.dev/promptpro.db')
const sleep = ms => new Promise(r => setTimeout(r, ms))
let app

function askHelper(request) {
  const body = Buffer.from(JSON.stringify(request))
  const head = Buffer.alloc(4)
  head.writeUInt32LE(body.length)
  const out = spawnSync(join(APP, 'Contents/MacOS/promptpro-host'), { env, input: Buffer.concat([head, body]), timeout: 15000 })
  assert.equal(out.status, 0, `helper failed: ${out.stderr}`)
  const reply = JSON.parse(out.stdout.subarray(4, 4 + out.stdout.readUInt32LE(0)).toString())
  assert.equal(reply.status, 'ok', JSON.stringify(reply))
  return reply.data
}

function cli(args, input) {
  const out = spawnSync(join(APP, 'Contents/MacOS/promptpro-cli'), args, { env, input: input ?? '', timeout: 15000 })
  return { code: out.status, out: out.stdout.toString(), err: out.stderr.toString() }
}

before(async () => {
  assert.ok(APP, 'set PROMPTPRO_APP (ci/macos/run.sh does)')
  app = spawn(join(APP, 'Contents/MacOS/PromptPro'), [], { env, stdio: 'ignore' })
  for (let i = 0; i < 120 && !existsSync(LIBRARY); i++) await sleep(250)
  assert.ok(existsSync(LIBRARY), `the app made no library at ${LIBRARY}`)
  askHelper({ type: 'save_prompt', text: 'Explain this error\n{{clipboard}}\nAnswer in {{style:steps|a paragraph}}.', category: 'CLI check' })
  askHelper({ type: 'save_prompt', text: 'Standup note for {{day=today}}', category: 'CLI check' })
})

after(() => {
  app?.kill()
  rmSync(HOME, { recursive: true, force: true })
})

test('the bundle carries the program and it names its version', () => {
  const r = cli(['--version'])
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /^promptpro \d+\.\d+\.\d+\n$/)
})

test('W-125 from a terminal, list the running app’s library from where the app keeps it', () => {
  const r = cli(['list', '--category', 'CLI check', '--json'])
  assert.equal(r.code, 0, r.err)
  const v = JSON.parse(r.out)
  assert.equal(v.count, 2)
  assert.deepEqual(v.prompts.map(p => p.title).sort(), ['Explain this error', 'Standup note for {{day=today}}'])
})

test('W-126 from a terminal, fill a prompt with piped text and a chosen value', () => {
  const r = cli(['use', 'explain this error', '--set', 'style=steps'], 'TypeError: x is undefined\n')
  assert.equal(r.code, 0, r.err)
  // The piped text's final line break is dropped: the only break before Answer is the prompt's own.
  assert.equal(r.out, 'Explain this error\nTypeError: x is undefined\nAnswer in steps.')
})

test('it refuses a missing blank with a message and no output', () => {
  const r = cli(['use', 'explain this error'], 'some text')
  assert.equal(r.code, 2)
  assert.equal(r.out, '')
  assert.match(r.err, /missing a value for style/)
})

test('W-127 from a terminal, check text for secrets: exit 1 on a key, which is never printed', () => {
  const key = 'xoxb-' + '1234567890-'.repeat(3) + 'abcdefABCDEF'
  const r = cli(['inspect'], `token=${key}`)
  assert.equal(r.code, 1, r.err)
  assert.match(r.out, /Looks like a secret: Slack Token/)
  assert.ok(!r.out.includes(key) && !r.err.includes(key))
})

test('W-128 an MCP client lists and fills prompts through promptpro-cli mcp', () => {
  const messages = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'gate', version: '0' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'use_prompt', arguments: { prompt: 'standup', values: { day: 'Friday' } } } },
  ]
  const r = cli(['mcp'], messages.map(m => JSON.stringify(m) + '\n').join(''))
  assert.equal(r.code, 0, r.err)
  const replies = r.out.trim().split('\n').map(l => JSON.parse(l))
  assert.equal(replies.length, 2)
  assert.equal(replies[1].result.structuredContent.text, 'Standup note for Friday')
})
