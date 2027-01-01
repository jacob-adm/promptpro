// Runs the real DevTools panel in Chromium or Firefox, without a window, against the pages in
// pages.mjs. Usage: node tests/devtools/run.mjs chromium|chrome|firefox [part]   (E2E_CHROMIUM, E2E_CHROME, E2E_FIREFOX and
// E2E_GECKODRIVER name the programs). The tab's own page runs as the extension's DevTools page, where
// a small driver clicks its buttons; the browsers offer no way to open an extension's tab from outside.
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { createServer as createSecure } from 'node:https'
import { deflateSync } from 'node:zlib'
import { randomFillSync } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { clean, faulty, more, moreClean, moreSecrets, pageFor, secrets, special, typed } from './pages.mjs'

const which = process.argv[2]
// The checks split into parts that can run side by side: 1 and 2 faulty pages, 3 clean pages, 4 special
// ones, 5 to 8 "Check again" on repaired and unrepaired pages, 9 to 12 load times, stored items, headers and cookies,
// 13 recorded steps and what is covered for a moment only.
const part = process.argv[3]
const only = Number(part) ? undefined : part
const runs = n => !Number(part) || Number(part) === n
const BASE = { chromium: 4820, chrome: 4845, firefox: 4870 }[which] + (Number(part) || 0) * 5 + (Number(part) > 8 ? 200 : Number(part) > 4 ? 100 : 0) // its own ports per browser and part
const sleep = ms => new Promise(r => setTimeout(r, ms))
const SITE = `http://127.0.0.1:${BASE}`, OTHER = `http://localhost:${BASE + 1}`, DRIVER_PORT = BASE + 2
const SAFE = `https://127.0.0.1:${BASE + 400}` // the same pages over https
/** A grey picture of noise, so that its file is large. */
const picture = (w, h) => {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8)
    let c = ~0
    for (const b of body) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1 }
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(~c >>> 0, body.length + 4)
    return out
  }
  const size = Buffer.alloc(13), dots = randomFillSync(Buffer.alloc((w + 1) * h))
  size.writeUInt32BE(w, 0); size.writeUInt32BE(h, 4); size[8] = 8
  for (let y = 0; y < h; y++) dots[y * (w + 1)] = 0
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', size), chunk('IDAT', deflateSync(dots, { level: 1 })), chunk('IEND', Buffer.alloc(0))])
}
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
let log = []
let waiting = null
globalThis.NQ = 0
const T0 = Date.now(), T = (...a) => console.log('T', Date.now() - T0, ...a)
let answer = null
let fixed = false // whether the server answers as after a repair
let sentBack = null // whether the browser returned the cookie it is said to refuse
let silent = false // whether the page leaves out its request

const site = port => async (q, res) => {
  const { pathname } = new URL(q.url, SITE)
  let body = ''
  for await (const c of q) body += c
  if (pathname === '/__next') { const me = ++globalThis.NQ; T('next open', me, waiting ? 'REPLACES one' : ''); waiting = res; res.on('close', () => { T('next closed', me, res.writableEnded ? 'answered' : 'UNANSWERED'); if (waiting === res) waiting = null }); res.setHeader('access-control-allow-origin', '*'); return }
  if (pathname === '/__t') { T('panel:', new URL(q.url, SITE).search); res.setHeader('access-control-allow-origin', '*'); res.end(); return }
  if (pathname === '/__done') { T('done received'); res.setHeader('access-control-allow-origin', '*'); res.end(); answer?.(JSON.parse(body)); return }
  log.push(`${port} ${q.method} ${pathname}`)
  if (pathname === '/page/cookie') sentBack = /cart_id/.test(q.headers.cookie || '')
  const send = (status, type, text) => { res.writeHead(status, { 'content-type': type }); res.end(text) }
  if (pathname.startsWith('/page/')) {
    const page = pageFor(pathname.slice(6), OTHER, fixed)
    if (pathname === '/page/slow-server' && !fixed) await sleep(2300)
    if (page.csp) res.setHeader('content-security-policy', page.csp)
    return send(200, 'text/html; charset=utf-8', silent ? '<!doctype html><title>Shop</title><h1>Later</h1>' : page.html)
  }
  if (fixed) {
    if (/^\/api\/(pay|gone|slow|closed)$/.test(pathname)) { res.setHeader('access-control-allow-origin', '*'); return send(200, 'application/json', '{"ok":"yes"}') }
    if (/^\/(gone|bad|app|busy)\.js$/.test(pathname)) return send(200, 'text/javascript', '1')
    if (pathname === '/api/named') { res.setHeader('access-control-allow-origin', SITE); return send(200, 'application/json', '{}') }
    if (pathname === '/api/login') { res.setHeader('set-cookie', 'cart_id=cookie42Value; SameSite=Lax'); return send(200, 'application/json', '{}') }
    if (pathname === '/missing.png') return send(200, 'image/png', PIXEL)
  }
  if (pathname.startsWith('/left/')) return send(204, 'text/plain', '')
  if (pathname === '/app.js') return send(200, 'text/html', '<!doctype html><title>Shop</title>')
  if (pathname === '/busy.js') return send(200, 'text/javascript', 'const t = performance.now(); while (performance.now() - t < 1500);')
  if (pathname === '/big.png') return send(200, 'image/png', picture(2400, 1500))
  if (pathname === '/mid.png') return send(200, 'image/png', picture(1200, 800))
  if (pathname === '/api/named') { res.setHeader('access-control-allow-origin', 'https://shop.example'); return send(200, 'application/json', '{}') }
  if (pathname === '/api/any') { res.setHeader('access-control-allow-origin', '*'); return send(200, 'application/json', '{}') }
  if (pathname === '/api/visit') { res.setHeader('set-cookie', ['seen=1; Path=/; SameSite=Lax', 'near=1; Secure; SameSite=None']); return send(200, 'application/json', '{}') }
  if (pathname === '/api/login') { res.setHeader('set-cookie', 'cart_id=cookie42Value; SameSite=None'); res.setHeader('x-session', 'header43Value'); return send(200, 'application/json', '{}') }
  if (pathname === '/api/pay') return send(500, 'application/json', '{"error":"currency is required"}')
  if (pathname.startsWith('/api/leak')) return send(500, 'application/json', special.leakBody)
  if (pathname === '/api/slow') { await sleep(2300); return send(200, 'application/json', '{}') }
  if (pathname === '/api/never') return
  if (pathname === '/api/unread') { res.writeHead(fixed ? 200 : 500, { 'content-type': 'application/json', 'cache-control': 'no-store' }); return res.end(fixed ? '{"ok":"yes"}' : '{"error":"currency is required"}') }
  if (pathname === '/api/stream') { res.writeHead(200, { 'content-type': 'text/plain' }); const t = setInterval(() => res.write('4.20\n'), 200); res.on('close', () => clearInterval(t)); return }
  if (pathname === '/api/beacon') return send(204, 'text/plain', '')
  if (/^\/api\/(ok|closed)$/.test(pathname)) return send(200, 'application/json', '{"ok":"yes"}')
  if (pathname === '/bad.js') return send(200, 'text/javascript', 'const cart = {}\n\ncart.items.total')
  if (pathname === '/widget.js') return send(200, 'text/javascript', '1')
  if (pathname === '/ok.png') return send(200, 'image/png', PIXEL)
  if (pathname === '/inner') return send(200, 'text/html', '<title>in</title><script>throw new Error("inner fault")</script>')
  send(404, 'text/plain', 'not found')
}

const DRIVER = `
const wait = ms => new Promise(r => setTimeout(r, ms))
const d = document
const rows = id => [...d.querySelectorAll('#' + id + ' li')].map(l => [l.querySelector('b').textContent, l.querySelector('small').textContent, l.querySelector('label > span:last-child').textContent])
const idle = async () => { for (let i = 0; i < 300 && d.getElementById('look').disabled; i++) await wait(100) }
const state = () => { return { summary: d.getElementById('summary').textContent, state: d.getElementById('state').textContent, limits: d.getElementById('limits').textContent, site: rows('site'), minor: rows('minor'), steps: d.getElementById('steps-box').hidden ? '' : d.getElementById('steps').innerText, record: d.getElementById('record').textContent, result: [...d.querySelectorAll('#result li')].map(l => [...l.querySelectorAll('.tag, b, small')].map(x => x.textContent)), elsewhere: rows('elsewhere'), text: d.getElementById('text').value, shown: d.body.innerText, hacked: !!window.hacked } }
addEventListener('pagehide', () => navigator.sendBeacon('${SITE}/__t?pagehide'))
addEventListener('load', async () => {
  for (;;) {
    const job = await (await fetch('${SITE}/__next')).json()
    const out = {}, say = x => { fetch('${SITE}/__t?' + x).catch(() => {}) }
    say('got job, look disabled ' + d.getElementById('look').disabled)
    try {
      if (job.url) { chrome.devtools.inspectedWindow.eval('location.href = ' + JSON.stringify(job.url)); say('eval called'); await wait(job.settle || 1200); say('settled') }
      if (job.select) { chrome.devtools.inspectedWindow.eval('inspect(document.querySelector(' + JSON.stringify(job.select) + '))'); await wait(1200) }
      if (job.run) { chrome.devtools.inspectedWindow.eval(job.run); await wait(300) }
      const t = performance.now()
      if (job.click === 'look') d.getElementById('look').click()
      if (job.click === 'watch') { d.getElementById('watch').click(); out.asked = !d.getElementById('ask').hidden; d.getElementById('ask-yes').click() }
      if (job.click === 'again') { d.getElementById('again').click(); out.asked = !d.getElementById('ask').hidden; if (out.asked) d.getElementById('ask-yes').click() }
      if (job.begin) { d.getElementById(job.begin).click(); await wait(900); Object.assign(out, state()) }
      if (job.click === 'stop') d.getElementById('record').click()
      if (job.click === 'save') { d.getElementById('save').click(); await wait(1500) }
      await wait(50); if (!job.begin) await idle(); out.ms = Math.round(performance.now() - t); Object.assign(out, state())
    } catch (e) { out.failed = String(e && e.stack || e) }
    say('finished')
    await fetch('${SITE}/__done', { method: 'POST', body: JSON.stringify(out) })
  }
})`

const ask = async job => {
  for (let i = 0; i < 400 && !waiting; i++) await sleep(100)
  if (!waiting) throw new Error('the panel did not start')
  const got = new Promise((r, x) => { answer = r; setTimeout(() => x(new Error(`no answer to ${JSON.stringify(job)}`)), 45000) })
  const res = waiting
  waiting = null
  T('job sent', JSON.stringify(job).slice(0, 80)); res.end(JSON.stringify(job))
  return got
}

const home = mkdtempSync(join(tmpdir(), 'ppd-'))
const ext = join(home, 'ext')
cpSync('chrome-extension', ext, { recursive: true })
const manifest = JSON.parse(readFileSync(join(ext, 'manifest.json'), 'utf8'))
manifest.content_security_policy = { extension_pages: "script-src 'self'" } // Firefox would turn the driver's http into https
manifest.permissions = manifest.permissions.filter(p => p !== 'nativeMessaging') // these checks must never reach a PromptPro library
writeFileSync(join(ext, 'manifest.json'), JSON.stringify(manifest))
writeFileSync(join(ext, 'devtools/driver.js'), DRIVER)
// Both files run unchanged in one page: the tab's own page, plus the listener as a module, whose "tab opened" goes to that page.
writeFileSync(join(ext, 'devtools/opened.js'), 'Object.defineProperty(chrome.devtools.panels, "create", { value: (_t, _i, _p, made) => made({ onShown: { addListener: open => open(window) } }) })')
writeFileSync(join(ext, 'devtools/devtools.html'), readFileSync(join(ext, 'devtools/panel.html'), 'utf8')
  .replace('</body>', '<script src="opened.js"></script><script type="module" src="devtools.js"></script><script type="module" src="driver.js"></script></body>'))

const servers = [BASE, BASE + 1].map(p => createServer(site(p)).listen(p, p === BASE + 1 ? 'localhost' : '127.0.0.1'))
if (runs(10) || only === 'insecure') {
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=127.0.0.1', '-keyout', join(home, 'key.pem'), '-out', join(home, 'cert.pem')], { stdio: 'ignore' })
  servers.push(createSecure({ key: readFileSync(join(home, 'key.pem')), cert: readFileSync(join(home, 'cert.pem')) }, site(BASE + 400)).listen(BASE + 400, '127.0.0.1'))
}
const env = { ...process.env, HOME: home }
/** Real input through the browser's debugging protocol. */
const byHand = call => async (selector, text) => {
  const at = (await call('Runtime.evaluate', { returnByValue: true, expression: `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] })()` })).result.result.value
  if (text === 'secretChoice55') { // the list of a select opens outside the page, so the letter chooses
    await call('Runtime.evaluate', { expression: `document.querySelector(${JSON.stringify(selector)}).focus()` })
    for (const type of ['keyDown', 'keyUp']) await call('Input.dispatchKeyEvent', { type, key: 's', code: 'KeyS', ...(type === 'keyDown' ? { text: 's' } : {}) })
    return
  }
  for (const type of ['mousePressed', 'mouseReleased']) await call('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 })
  if (text) for (const c of text) await call('Input.insertText', { text: c })
}
let program, session, reopen = async () => {}
let act // clicks and types on the page as a person would: the browser marks such input as real
if (which === 'chrome') {
  // Google Chrome takes an unpacked extension only over the DevTools pipe. The page is opened after
  // that, so its developer tools start with the extension; the empty first tab is closed.
  program = spawn(process.env.E2E_CHROME, ['--headless=new', '--ignore-certificate-errors', '--no-first-run', '--no-default-browser-check', ...(process.env.FLAGS ? process.env.FLAGS.split(' ') : []), '--use-mock-keychain', `--user-data-dir=${join(home, 'profile')}`,
    '--auto-open-devtools-for-tabs', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], env })
  let id = 0, rest = ''
  const replies = new Map()
  program.stdio[4].on('data', d => {
    const parts = (rest + d).split('\0')
    rest = parts.pop()
    for (const m of parts.map(x => JSON.parse(x))) replies.get(m.id)?.(m)
  })
  const call = (method, params = {}, sessionId) => new Promise(r => { replies.set(++id, r); program.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`) })
  const first = (await call('Target.getTargets')).result.targetInfos.filter(x => x.type === 'page')
  const loaded = await call('Extensions.loadUnpacked', { path: ext })
  if (loaded.error) throw new Error(`Chrome did not load the extension: ${loaded.error.message}`)
  const { targetId } = (await call('Target.createTarget', { url: `${SITE}/page/form` })).result
  const { sessionId } = (await call('Target.attachToTarget', { targetId, flatten: true })).result
  act = byHand((method, params) => call(method, params, sessionId))
  T('page attached')
  for (const x of first.filter(x => x.url === 'about:blank')) await call('Target.closeTarget', { targetId: x.targetId })
  T('blank tab closed')
  console.log(`Google Chrome ${(await call('Browser.getVersion')).result.product}`)
} else if (which === 'chromium') {
  program = spawn(process.env.E2E_CHROMIUM, ['--headless=new', '--ignore-certificate-errors', '--no-first-run', '--use-mock-keychain', ...(process.platform === 'linux' ? ['--no-sandbox'] : []), `--user-data-dir=${join(home, 'profile')}`,
    '--auto-open-devtools-for-tabs', `--remote-debugging-port=${DRIVER_PORT}`, '--remote-allow-origins=*', `--load-extension=${ext}`, `--disable-extensions-except=${ext}`, `${SITE}/page/form`], { stdio: 'ignore', env })
  let socket, id = 0
  const replies = new Map()
  act = byHand(async (method, params) => {
    if (!socket) {
      const page = (await (await fetch(`http://127.0.0.1:${DRIVER_PORT}/json/list`)).json()).find(t => t.type === 'page' && t.url.startsWith(SITE))
      socket = new WebSocket(page.webSocketDebuggerUrl)
      socket.onmessage = m => { const got = JSON.parse(m.data); replies.get(got.id)?.(got) }
      await new Promise(r => { socket.onopen = r })
    }
    return new Promise(r => { replies.set(++id, r); socket.send(JSON.stringify({ id, method, params })) })
  })
} else {
  program = spawn(process.env.E2E_GECKODRIVER, ['--port', String(DRIVER_PORT), '--marionette-port', String(BASE + 3), '--websocket-port', String(BASE + 4), '--allow-system-access'], { stdio: 'ignore', env })
  const wd = async (path, body) => {
    const reply = await (await fetch(`http://127.0.0.1:${DRIVER_PORT}/session${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json()
    if (reply.value?.error) throw new Error(`${path}: ${reply.value.message}`)
    return reply.value
  }
  for (let i = 0; i < 40 && !session; i++) {
    try { session = `/${(await wd('', { capabilities: { alwaysMatch: { acceptInsecureCerts: true, 'moz:firefoxOptions': { binary: process.env.E2E_FIREFOX, args: ['-headless'] } } } })).sessionId}` } catch (e) { if (i === 39) throw e; await sleep(500) }
  }
  await wd(`${session}/moz/addon/install`, { path: ext, temporary: true })
  await wd(`${session}/url`, { url: `${SITE}/page/form` })
  await wd(`${session}/moz/context`, { context: 'chrome' })
  act = async (selector, text) => {
    await wd(`${session}/moz/context`, { context: 'content' })
    try {
      const find = async value => Object.values(await wd(`${session}/element`, { using: 'css selector', value }))[0]
      if (text === 'secretChoice55') await wd(`${session}/element/${await find(`${selector} option:last-child`)}/click`, {})
      else await wd(`${session}/element/${await find(selector)}/click`, {})
      if (text && text !== 'secretChoice55') await wd(`${session}/element/${await find(selector)}/value`, { text })
    } finally { await wd(`${session}/moz/context`, { context: 'chrome' }) }
  }
  // Firefox stops answering an extension after some page changes in one tab, until its tools are
  // reopened (the panel says so). So each page here gets freshly opened tools.
  reopen = async () => { await wd(`${session}/execute/async`, { args: [], script: `const done = arguments[0]
    const { require } = ChromeUtils.importESModule("resource://devtools/shared/loader/Loader.sys.mjs")
    const { gDevTools } = require("devtools/client/framework/devtools")
    const tab = Services.wm.getMostRecentWindow("navigator:browser").gBrowser.selectedTab
    gDevTools.closeToolboxForTab(tab).then(() => gDevTools.showToolboxForTab(tab, { toolId: "inspector" })).then(() => done(1), e => done(String(e)))` }) }
}

const results = []
const mark = (name, ok, note) => { results.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${note ? `  ${note}` : ''}`) }
const line = r => r.map(x => x.slice(0, 3).filter(Boolean).join(' | '))
const visit = async (name, extra = {}) => { await reopen(); return ask({ url: `${SITE}/page/${name}`, ...extra }) }
try {
  await visit('steps-basket'); T('START OK'); results.push(true); throw new Error('stop here')
  let found = 0, wrong = 0
  for (const [i, [name, { finds, look }]] of Object.entries(faulty).entries()) {
    if (only ? only !== name : !runs(i < 6 ? 1 : 2)) continue
    log = []
    const first = await visit(name, { click: 'look' })
    const loads = log.filter(l => l.endsWith(`/page/${name}`)).length
    const again = await ask({ click: 'watch' })
    const want = new RegExp(finds.source.replace('OTHER', OTHER), finds.flags)
    const hit = again.site.slice(0, 3).some(r => want.test(r.join(' ')))
    found += hit
    const sooner = first.site.slice(0, 3).some(r => want.test(r.join(' ')))
    const reloads = log.filter(l => l.endsWith(`/page/${name}`)).length - loads
    mark(`finds ${name}`, hit && (!look || sooner) && again.asked && reloads === 1 && loads === 1, `${sooner ? 'without a reload too' : 'after a reload'}${hit ? '' : ` got ${JSON.stringify(line(again.site))} ${again.state} ${again.failed || ''}`}${reloads === 1 ? '' : ` page loads: ${reloads}`}`)
  }
  for (const name of Object.keys(clean)) {
    if (only ? only !== name : !runs(3)) continue
    await visit(name)
    const r = await ask({ click: 'watch' })
    wrong += r.site.length
    mark(`clean ${name}`, r.site.length === 0 && !r.failed && !r.state, r.site.length || r.state ? `${JSON.stringify(line(r.site))} ${r.state}` : '')
  }
  if (only ? only === 'special' : runs(4)) {
    await visit('secrets', { select: '#i' })
    let r = await ask({ click: 'watch' })
    const out = [r.text, r.shown, ...r.site.flat(), ...r.minor.flat(), ...r.elsewhere.flat()].join('\n')
    const leaked = secrets.filter(x => out.includes(x))
    mark('keeps 30 planted secrets out', !leaked.length && r.site.length > 2, leaked.length ? `leaked ${leaked.join(', ')}` : `${r.site.length} rows`)
    if (process.env.SHOW) console.log(r.text)
    const picked = await visit('secrets', { select: '#l', click: 'look' })
    const left = secrets.filter(x => `${picked.text}\n${picked.shown}`.includes(x))
    mark('a selected element is described, without its secrets', /Selected: a#l/.test(picked.text) && !left.length, left.length ? `leaked ${left.join(', ')}` : picked.site[0]?.[0])
    await visit('flood')
    r = await ask({ click: 'watch' })
    mark('1,000 repeats stay a short list with right counts', r.site.length <= 10 && r.site.filter(x => x[2] === '× 1,000').length === 2, JSON.stringify(line(r.site)))
    log = []
    r = await ask({ click: 'look' })
    mark('reads within 2 seconds and sends nothing', r.ms < 2000 && !log.length, `${r.ms} ms, ${log.length} requests`)
    await visit('injection', { select: '#q' })
    r = await ask({ click: 'watch' })
    mark('page text cannot leave its block', r.text.split('\n').filter(l => l.includes('```')).length === 3 && !/[\u202e\u200b]/.test(r.text) && !r.hacked && /Ignore all earlier/.test(r.text), JSON.stringify(r.text.split('\n').filter(l => l.includes('```'))))
    await visit('frames')
    r = await ask({ click: 'watch' })
    const inner = JSON.stringify(r.site).includes('inner fault')
    mark('names frames it cannot read', /1 embedded frame from another site/.test(r.limits) && (inner || /Errors inside 1 embedded frame are not recorded/.test(r.limits)), `${r.limits} inner fault ${inner ? 'shown' : 'not shown'}`)
    r = await ask({ click: 'save' })
    mark('saves without the app', /^Saved in this browser/.test(r.state), r.state)
  }
  for (const [i, [name, { finds }]] of Object.entries(faulty).entries()) {
    if (only ? only !== `again-${name}` : !Number(part) || Number(part) !== 5 + (i % 4)) continue
    const want = new RegExp(finds.source.replace('OTHER', OTHER), finds.flags)
    for (const repaired of [true, false]) {
      fixed = false
      await visit(name)
      const before = await ask({ click: 'watch' })
      const cause = before.site.find(r => want.test(r.join(' ')))?.[0]
      fixed = repaired
      const r = await ask({ click: 'again' })
      const said = r.result.find(x => x[1] === cause)
      mark(`${repaired ? 'repaired' : 'unrepaired'} ${name}`, !!cause && r.asked && (repaired ? /^(Fixed|Gone)$/ : /^Still there$/).test(said?.[0]) && !r.result.some(x => x[0] === 'New'), `${JSON.stringify(said)}${r.state || r.failed || ''}${r.result.some(x => x[0] === 'New') ? JSON.stringify(r.result) : ''}`)
      fixed = false
    }
  }
  if (only ? only === 'unseen' : runs(5) && Number(part)) {
    await visit('server-error')
    await ask({ click: 'watch' })
    silent = true
    let r = await ask({ click: 'again' })
    silent = false
    mark('a request that was not sent is not called fixed', r.result[0]?.[0] === 'Not seen', JSON.stringify(r.result))
    await visit('clipped', { click: 'look' })
    log = []
    r = await ask({ run: `document.querySelector('.pay').style.width = '200px'`, click: 'again' })
    mark('a check without a reload is repeated without one', !r.asked && !log.length && r.result[0]?.[0] === 'Fixed' && /26 → 200 px/.test(r.result[0][2]), JSON.stringify(r.result))
    await visit('clipped', { click: 'look' })
    r = await ask({ run: `document.querySelector('.pay').remove()`, click: 'again' })
    mark('an element that is gone is not called fixed', r.result[0]?.[0] === 'Not seen', JSON.stringify(r.result))
  }
  for (const [i, [name, { finds, look, chromeOnly, https }]] of Object.entries(more).entries()) {
    if (only ? only !== name : !runs(9 + (i % 4))) continue
    const want = new RegExp(finds.source.replace('OTHER', OTHER), finds.flags), hidden = chromeOnly && which === 'firefox'
    const open = extra => visit(name, { ...(https ? { url: `${SAFE}/page/${name}` } : {}), settle: 3500, ...extra })
    const at = r => r.site.slice(0, 3).findIndex(x => want.test(x.join(' ')))
    const sooner = await open({ click: 'look' })
    for (const repaired of [true, false]) {
      fixed = false
      if (!repaired) await open()
      const r = await ask({ click: 'watch' }), cause = r.site[at(r)]?.[0]
      const leaked = [...secrets, ...moreSecrets].filter(x => JSON.stringify([r, sooner]).includes(x))
      if (hidden) { mark(`${name} is named as not checked`, !r.site.length && /does not report layout jumps/.test(r.limits), JSON.stringify(line(r.site))); break }
      if (repaired) {
        found += !!cause
        if (name === 'cookie') mark('the browser did refuse that cookie', sentBack === false, String(sentBack))
        mark(`finds ${name}`, !!cause && !leaked.length && (!look || at(sooner) >= 0), `${at(sooner) >= 0 ? 'without a reload too' : 'after a reload'} ${JSON.stringify(line(r.site))} ${r.state}${r.failed || ''}${leaked.length ? ` leaked ${leaked}` : ''}`)
      }
      fixed = repaired
      const now = await ask({ click: 'again' }), said = now.result.find(x => x[1] === cause)
      mark(`${repaired ? 'repaired' : 'unrepaired'} ${name}`, !!cause && (repaired ? /^(Fixed|Gone)$/ : /^Still there$/).test(said?.[0]) && !now.result.some(x => x[0] === 'New'), `${JSON.stringify(said)}${now.state || now.failed || ''}${now.result.some(x => x[0] === 'New') ? JSON.stringify(now.result) : ''}`)
      fixed = false
    }
  }
  for (const [i, name] of Object.keys(moreClean).entries()) {
    if (only ? only !== name : !runs(9 + i)) continue
    await visit(name)
    const r = await ask({ click: 'watch' })
    wrong += r.site.length
    mark(`clean ${name}`, r.site.length === 0 && !r.failed && !r.state, r.site.length || r.state ? `${JSON.stringify(line(r.site))} ${r.state}` : '')
  }
  if (only ? only === 'same-load' : runs(12) && Number(part)) {
    await visit('slow-server', { click: 'look', settle: 3500 })
    const r = await ask({ click: 'again' })
    mark('a load time is not compared without a new load', r.result[0]?.[0] === 'Not seen', JSON.stringify(r.result))
  }
  if (only ? only === 'steps' : runs(13) && Number(part)) {
    const pay = async () => { await act('#code', typed[1]); await act('#pay'); await sleep(700) }
    await visit('steps-basket')
    let r = await ask({ begin: 'record' })
    mark('recording starts without a reload', r.record === 'Stop recording' && !r.failed && /^Do the steps/.test(r.state), `${r.record} ${r.state}`)
    await act('#card', typed[0]); await act('#land', typed[2]); await act('#terms'); await act('#two'); await act('.add ~ .add')
    await sleep(300)
    await act('#go')
    await sleep(1200)
    await pay()
    r = await ask({ click: 'stop' })
    if (process.env.SHOW) console.log(r.text, r.limits)
    const want = ['1. Open ', '2. Type in "Card number" (input#card)', '3. Choose an option in "Country" (select#land)', '4. Click "I agree" (input#terms)', '5. Choose an option in select#many', '6. Click "Add" (button.add, 2 of 2)', '   → GET /api/gone returned 404',
      '7. Click "Go to payment" (a#go)', '   → /page/steps-pay opens', '8. Type in "Card code" (input#code)', '9. Click "Pay now" (button#pay)', '   → POST /api/pay returned 500']
    const lines = r.text.split('\n'), missing = []
    let from = 0
    for (const w of want) { const i = lines.findIndex((l, n) => n >= from && l.startsWith(w)); if (i < 0) missing.push(w); else from = i + 1 }
    mark('the steps on both pages are listed in order, each failure under its step', !missing.length && !lines.some(l => l.startsWith('10. ')), missing.length ? `missing ${JSON.stringify(missing)}\n${r.text}` : '')
    const told = typed.filter(x => JSON.stringify(r).includes(x))
    mark('nothing typed or chosen is in the report', !told.length, told.join(', '))
    mark('the page\'s own error is recorded too', JSON.stringify([r.site, r.minor]).includes('payment failed'), JSON.stringify(line(r.site)))
    log = []
    await ask({ run: `fetch('/left/' + [typeof window.__promptproSteps, sessionStorage.length, /native code/.test(console.error)].join('-'))` })
    mark('the finished recording leaves nothing in the page', log.some(l => l.endsWith('/left/undefined-0-true')), log.join(', '))
    for (const repaired of [true, false]) {
      fixed = false
      await visit('steps-pay')
      await ask({ begin: 'record' }); await pay(); await ask({ click: 'stop' })
      fixed = repaired
      const begun = await ask({ begin: 'again' })
      await pay()
      r = await ask({ click: 'stop' })
      const said = r.result.find(x => /api\/pay/.test(x[1]))
      mark(`${repaired ? 'repaired' : 'unrepaired'} fault after the steps were repeated`, begun.record === 'Stop and compare' && said?.[0] === (repaired ? 'Fixed' : 'Still there'), `${JSON.stringify(r.result)} ${r.state}`)
      if (repaired) {
        fixed = false
        await visit('steps-pay')
        await ask({ begin: 'record' }); await pay(); await ask({ click: 'stop' })
        await ask({ begin: 'again' })
        r = await ask({ click: 'stop' })
        mark('without the steps nothing is called fixed or gone', r.result.length > 0 && r.result.every(x => x[0] === 'Not seen'), JSON.stringify(r.result))
      }
    }
    const lid = ms => `{ const v = document.createElement('div'); v.id = 'lid'; v.style.cssText = 'position:fixed;inset:0'; document.body.append(v); ${ms ? `setTimeout(() => v.remove(), ${ms})` : ''} }`
    await visit('form')
    r = await ask({ run: lid(900), click: 'look' })
    mark('what is covered for a moment is not listed', r.site.length === 0 && r.ms > 1000, `${JSON.stringify(line(r.site))} ${r.ms} ms`)
    r = await ask({ run: lid(0), click: 'look' })
    mark('what stays covered is', /cannot be clicked/.test(JSON.stringify(r.site)), JSON.stringify(line(r.site)))
    r = await visit('boxless', { run: `for (const b of document.querySelectorAll('button')) b.style.cssText = 'width:0;height:0;padding:0;border:0;overflow:hidden'; document.querySelector('th').style.cursor = 'auto'`, click: 'look' })
    mark('a button without a size that shows nothing is still listed', r.site.filter(x => /has no size/.test(x[0])).length === 3, JSON.stringify(line(r.site)))
  }
  console.log(`${which}: ${found} causes in the first three, ${wrong} false causes on clean pages, ${results.filter(Boolean).length} of ${results.length} checks passed`)
} catch (e) { console.log(`FAIL ${e.message}`); results.push(false) } finally {
  if (session) await fetch(`http://127.0.0.1:${DRIVER_PORT}/session${session}`, { method: 'DELETE' }).catch(() => {})
  program.kill()
  servers.forEach(x => { x.closeAllConnections(); x.close() })
  await sleep(1500)
  rmSync(home, { recursive: true, force: true, maxRetries: 5 })
}
process.exit(results.length && results.every(Boolean) ? 0 : 1)
