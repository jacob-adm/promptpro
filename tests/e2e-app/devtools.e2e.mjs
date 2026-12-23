// The PromptPro tab in Chromium's developer tools. The parts of tests/devtools/run.mjs check what
// it finds and leaves out; the second test opens the real tab and copies its prompt.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { devtools, readClipboard, sleep, writeClipboard } from './chromium.mjs'
import { parts } from '../devtools/parts.mjs'

const BROWSER = process.env.E2E_CHROMIUM ?? 'e2e-chromium'
const PORT = 9347
const home = mkdtempSync(join(tmpdir(), 'ppd-'))
let browser, server

after(async () => {
  browser?.kill()
  server?.closeAllConnections()
  server?.close()
  await sleep(1000)
  rmSync(home, { recursive: true, force: true, maxRetries: 5 })
})

test('W-140 the DevTools tab names the cause on twelve faulty pages, none on six sound ones, and keeps thirty secrets out', async () => {
  for (const { code, out } of await parts('chromium', { E2E_CHROMIUM: BROWSER }, 4)) {
    console.log(out)
    assert.equal(code, 0, out)
  }
})

test('W-140 the tab opens in the real developer tools, loads the page again after asking, and copies its prompt', async () => {
  const ext = join(home, 'ext')
  cpSync('chrome-extension', ext, { recursive: true })
  const manifest = JSON.parse(readFileSync(join(ext, 'manifest.json'), 'utf8'))
  manifest.permissions = manifest.permissions.filter(p => p !== 'nativeMessaging') // no PromptPro library is touched
  writeFileSync(join(ext, 'manifest.json'), JSON.stringify(manifest))
  let loads = 0
  server = createServer((req, res) => {
    if (req.url === '/') loads++
    if (req.url === '/api/pay') res.statusCode = 500
    res.setHeader('content-type', req.url === '/' ? 'text/html' : 'application/json')
    res.end(req.url === '/' ? '<!doctype html><title>Checkout</title><h1>Checkout</h1><script>fetch("/api/pay", { method: "POST", body: "{}" })</script>' : '{"error":"currency is required"}')
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  browser = spawn(BROWSER, ['--no-sandbox', '--no-first-run', `--user-data-dir=${join(home, 'profile')}`, '--auto-open-devtools-for-tabs', `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*',
    `--load-extension=${ext}`, `--disable-extensions-except=${ext}`, `http://127.0.0.1:${server.address().port}/`], { stdio: 'ignore' })
  const target = async part => {
    for (let i = 0; i < 80; i++) {
      try {
        const found = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find(t => t.url.includes(part))
        if (found) return devtools(found.webSocketDebuggerUrl)
      } catch { /* not up yet */ }
      await sleep(250)
    }
    assert.fail(`no ${part} in the browser`)
  }
  const tools = await target('devtools://')
  // The tab can sit behind the "»" of a narrow window, so DevTools' own code opens it.
  let opened = false
  for (let i = 0; i < 40 && !opened; i++) {
    opened = (await tools.evaluate(`(async () => {
      const inspector = (await import('./ui/legacy/legacy.js')).InspectorView.InspectorView.instance()
      const id = inspector.tabbedPane.tabIds().find(t => /PromptPro$/.test(t))
      if (id) await inspector.showPanel(id)
      return !!id
    })()`)).result?.result?.value === true
    if (!opened) await sleep(250)
  }
  assert.ok(opened, 'the developer tools have no PromptPro tab')
  const panel = await target('/devtools/panel.html')
  const before = loads
  await panel.value(`document.getElementById('watch').click(), 1`)
  assert.equal(await panel.value(`document.getElementById('ask').hidden`), false, 'it does not ask before it loads the page again')
  await sleep(500)
  assert.equal(loads, before, 'the page was loaded before the answer')
  await panel.value(`document.getElementById('ask-yes').click(), 1`)
  let text = ''
  for (let i = 0; i < 60 && !/currency is required/.test(text); i++) { await sleep(250); text = await panel.value(`document.getElementById('text').value`) }
  assert.match(text, /1\. POST \/api\/pay returned 500\n {3}currency is required/)
  assert.equal(loads, before + 1)
  writeClipboard('before')
  await panel.call('Runtime.evaluate', { expression: `document.getElementById('copy').click()`, userGesture: true })
  await sleep(500)
  assert.equal(readClipboard(), text)
})
