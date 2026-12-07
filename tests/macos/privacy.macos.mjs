// The Privacy page's two facts on macOS: the database is readable only by your account, and the
// running app holds no connection to another machine. Run by ci/macos/run.sh, which builds PromptPro.app.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { answerFirstRun, waitForText } from './ax.mjs'

const APP = process.env.PROMPTPRO_APP
const HOME = mkdtempSync('/tmp/ppm-') // short: the app's single-instance socket lives under HOME
const FOLDER = join(HOME, 'Library/Application Support/com.promptpro.dev')
const env = { ...process.env, HOME }
const sleep = ms => new Promise(r => setTimeout(r, ms))
let app
let webkitBefore

/** WebKit's helper processes (the web view's network and content processes run as these). */
const webkitProcesses = () => spawnSync('pgrep', ['-f', 'com.apple.WebKit'], { encoding: 'utf8' }).stdout.trim().split('\n').filter(Boolean)

before(async () => {
  assert.ok(APP, 'set PROMPTPRO_APP to the built PromptPro.app')
  webkitBefore = new Set(webkitProcesses())
  app = spawn(join(APP, 'Contents/MacOS/PromptPro'), [], { env, stdio: 'ignore' })
  await answerFirstRun(app.pid) // the card is modal: the main window shows only once it is answered
  await waitForText(app.pid, t => t.includes('Prompts'), 'the main window')
})

after(async () => {
  if (app && app.exitCode === null) {
    const exited = new Promise(r => app.once('exit', r))
    app.kill()
    await exited
  }
  rmSync(HOME, { recursive: true, force: true, maxRetries: 5 })
})

test('privacy on macOS: the database and its folder are readable only by your account', () => {
  const mode = p => (statSync(p).mode & 0o777).toString(8)
  assert.equal(mode(FOLDER), '700', 'data folder mode')
  assert.equal(mode(join(FOLDER, 'promptpro.db')), '600', 'database file mode')
})

test('privacy on macOS: the running app holds no connection to another machine', async () => {
  // The app, plus the WebKit processes that started with its window (its web view's network process among them).
  const pids = [String(app.pid), ...webkitProcesses().filter(p => !webkitBefore.has(p))]
  const seen = new Set()
  for (let i = 0; i < 20; i++) {
    // -n -P: numeric addresses and ports; -a: only sockets of these processes.
    const out = spawnSync('lsof', ['-n', '-P', '-a', '-i', '-p', pids.join(',')], { encoding: 'utf8' }).stdout
    for (const line of out.split('\n').slice(1).filter(Boolean)) {
      const remote = line.match(/->(\S+)/)?.[1]
      if (remote && !/^(127\.|\[::1\]|\[::ffff:127\.)/.test(remote)) seen.add(line.replace(/\s+/g, ' '))
    }
    await sleep(250)
  }
  assert.deepEqual([...seen], [], 'the app held a connection to another machine')
})
