// The Privacy page's two facts, checked on the real, built app: the database is readable only by
// your account, and PromptPro makes no network requests.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, readlinkSync, statSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, resetData, startDriver, stopDriver } from './app.mjs'

before(startDriver)
after(stopDriver)

const BIN = resolve(process.env.PROMPTPRO_BIN ?? 'src-tauri/target/debug/prompt-pro')
const FOLDER = join(homedir(), '.local/share/com.promptpro.dev')
const sleep = ms => new Promise(r => setTimeout(r, ms))

test('privacy: the database and its folder are readable only by your account', async () => {
  resetData()
  const app = await launch()
  try {
    await app.clickButton('New')
    await app.fill('#prompt-main-textarea', 'A private prompt')
    await app.clickCss('form button[type="submit"]')
    await app.step('the prompt is saved', () => app.waitFor('the saved prompt', 'return document.body.innerText.includes("A private prompt")'))
    const mode = p => (statSync(p).mode & 0o777).toString(8)
    assert.equal(mode(FOLDER), '700', 'data folder mode')
    assert.equal(mode(join(FOLDER, 'promptpro.db')), '600', 'database file mode')
  } finally {
    await app.quit()
  }
})

/** Packets sent so far by each network interface other than loopback. */
function sentPackets() {
  return Object.fromEntries(readdirSync('/sys/class/net').filter(i => i !== 'lo' && existsSync(`/sys/class/net/${i}/statistics`))
    .map(i => [i, Number(readFileSync(`/sys/class/net/${i}/statistics/tx_packets`, 'utf8'))]))
}

/** PromptPro's process and every process it started (the webview's web and network processes). */
function appProcesses() {
  const rows = spawnSync('ps', ['-eo', 'pid=,ppid=,args='], { encoding: 'utf8' }).stdout.trim().split('\n')
    .map(l => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean)
  const pids = new Set(rows.filter(r => r[3].startsWith(BIN)).map(r => r[1]))
  for (let grew = true; grew;) {
    grew = false
    for (const [, pid, ppid] of rows) if (pids.has(ppid) && !pids.has(pid)) { pids.add(pid); grew = true }
  }
  return [...pids]
}

/** Internet sockets the app's processes hold whose remote end is not this machine. */
function remoteSockets(pids) {
  const found = []
  for (const pid of pids) {
    let fds
    try { fds = readdirSync(`/proc/${pid}/fd`) } catch { continue } // the process has exited
    const inodes = new Set(fds.map(fd => { try { return readlinkSync(`/proc/${pid}/fd/${fd}`) } catch { return '' } })
      .map(l => l.match(/^socket:\[(\d+)\]$/)?.[1]).filter(Boolean))
    for (const table of ['tcp', 'tcp6', 'udp', 'udp6']) {
      let lines
      try { lines = readFileSync(`/proc/${pid}/net/${table}`, 'utf8').trim().split('\n').slice(1) } catch { continue }
      for (const cols of lines.map(l => l.trim().split(/\s+/))) {
        const [ip] = cols[2].split(':')
        const connected = !/^0+$/.test(ip) // all zeros: listening or not connected
        const loopback = ip.length === 8 ? ip.endsWith('7F') // 127.0.0.0/8, stored little-endian
          : ip === '00000000000000000000000001000000' || (ip.startsWith('0000000000000000FFFF0000') && ip.endsWith('7F'))
        if (inodes.has(cols[9]) && connected && !loopback) found.push(`${table} ${cols[1]} -> ${cols[2]} (pid ${pid})`)
      }
    }
  }
  return found
}

test('privacy: the running app sends nothing over the network', async () => {
  resetData()
  const before = sentPackets()
  assert.ok(Object.keys(before).length > 0, 'this check needs a network interface besides loopback')
  const seen = new Set()
  let watching = true
  const watch = (async () => {
    while (watching) {
      for (const s of remoteSockets(appProcesses())) seen.add(s)
      await sleep(100)
    }
  })()
  const app = await launch()
  try {
    await app.clickButton('New')
    await app.fill('#prompt-main-textarea', 'Stays on this computer')
    await app.clickCss('form button[type="submit"]')
    await app.step('the prompt is saved', () => app.waitFor('the saved prompt', 'return document.body.innerText.includes("Stays on this computer")'))
    for (const [path, heading] of [['/inbox', 'Inbox'], ['/queue', 'Clip queue'], ['/inspector', 'Text inspector'],
      ['/library', 'Libraries'], ['/experiments', 'A/B testing'], ['/security', 'Privacy'], ['/settings', 'Settings']]) {
      await app.run('history.pushState({}, "", arguments[0]); dispatchEvent(new PopStateEvent("popstate"))', path)
      await app.step(`the ${heading} page`, () => app.waitFor(`the ${heading} page`, 'return location.pathname === arguments[0]', path))
      await sleep(300)
    }
    await sleep(3000) // time for anything sent in the background
  } finally {
    await app.quit()
    watching = false
    await watch
  }
  assert.deepEqual([...seen], [], 'the app held a connection to another machine')
  assert.deepEqual(sentPackets(), before, 'packets left a network interface while the app ran')
})
