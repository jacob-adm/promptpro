// The Firefox side of the stage: the same steps as in Chrome, with real clicks and keys. Firefox shows an outside program
// neither its side panel nor its developer tools' tabs, so places and texts are read with small scripts in its own window.
import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { SCALE, click, frame, key, move, poll, shot, sleep } from './stage.mjs'

const PREFS = {
  'layout.css.devPixelsPerPx': String(SCALE), 'extensions.activeThemeID': 'firefox-compact-dark@mozilla.org', 'ui.systemUsesDarkTheme': 1, 'layout.css.prefers-color-scheme.content-override': 0,
  'browser.tabs.inTitlebar': 1, 'devtools.toolbox.host': 'bottom', 'devtools.toolbox.footer.height': 330, 'devtools.theme': 'dark', 'devtools.toolbox.selectedTool': 'inspector', 'devtools.everOpened': true, 'devtools.inspector.three-pane-enabled': false,
  'browser.aboutwelcome.enabled': false, 'browser.startup.homepage_override.mstone': 'ignore', 'datareporting.policy.dataSubmissionEnabled': false, 'termsofuse.bypassNotification': true, 'browser.shell.checkDefaultBrowser': false, 'browser.toolbars.bookmarks.visibility': 'never',
  'security.allow_parent_unrestricted_js_loads': true,
}

export async function firefoxStage(url) {
  const driver = spawn('geckodriver', ['--port', '4555', '--allow-system-access'], { stdio: 'ignore', env: { ...process.env, MOZ_GTK_TITLEBAR_DECORATION: 'client' } })
  const wd = async (path, body) => {
    const reply = await (await fetch(`http://127.0.0.1:4555/session${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json()
    if (reply.value?.error) throw new Error(`${path}: ${reply.value.message}`)
    return reply.value
  }
  const s = `/${await poll(async () => (await wd('', { capabilities: { alwaysMatch: { 'moz:firefoxOptions': { binary: '/opt/firefox/firefox', prefs: PREFS } } } })).sessionId, 'Firefox')}`
  await wd(`${s}/moz/addon/install`, { path: resolve('chrome-extension'), temporary: true })
  await wd(`${s}/url`, { url })
  await wd(`${s}/moz/context`, { context: 'chrome' })
  const run = async (script, ...args) => {
    const r = await wd(`${s}/execute/async`, { args, script: `const args = [...arguments], done = args.pop(); const win = Services.wm.getMostRecentWindow('navigator:browser'), doc = win.document;
      (async () => { ${script} })().then(v => done({ v }), e => done({ e: String(e) }))` })
    if (r.e) throw new Error(r.e)
    return r.v
  }
  const button = `[...doc.querySelectorAll('.unified-extensions-item, #nav-bar toolbaritem, #nav-bar toolbarbutton')].find(x => x.getBoundingClientRect().width > 0 && /promptpro/i.test(x.id + ' ' + (x.getAttribute('data-extensionid') || '') + ' ' + (x.getAttribute('label') || '')))`
  await run(`
    const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs')
    await (await AddonManager.getAddonByID('firefox-compact-dark@mozilla.org'))?.enable()
    win.maximize(); doc.documentElement.removeAttribute('remotecontrol')
    const item = win.CustomizableUI.getWidgetIdsInArea('unified-extensions-area').find(i => /promptpro/i.test(i))
    if (item) win.CustomizableUI.addWidgetToArea(item, 'nav-bar')
    for (const x of ['firefox-view-button', 'fxa-toolbar-menu-button', 'sidebar-button']) try { win.CustomizableUI.removeWidgetFromArea(x) } catch {}
    win.SidebarController.hide()`)
  await sleep(1500)

  // Where each part lives in Firefox's own window; the page, side panel and tab run in other processes.
  const FIND = {
    page: `win.gBrowser.selectedBrowser`,
    side: `win.SidebarController.browser.contentDocument.getElementById('webext-panels-browser')`,
    panel: `(() => { const look = d => { for (const f of d.querySelectorAll('iframe, browser')) { if (/devtools.panel.html/.test(f.currentURI?.spec || '')) return f; try { const hit = f.contentDocument && look(f.contentDocument); if (hit) return hit } catch {} } }; return look(doc) })()`,
  }
  let n = 0
  const inside = where => ({ value: expression => run(`
    const b = ${FIND[where]}; if (!b?.messageManager) throw new Error('no ${where}')
    const mm = b.messageManager, name = 'demo:' + args[1]
    const got = new Promise(r => mm.addMessageListener(name, function f(m) { mm.removeMessageListener(name, f); r(m.data) }))
    mm.loadFrameScript('data:,' + encodeURIComponent('try { const v = (function (window, document) { return (' + args[0] + ') })(content, content.document); sendAsyncMessage("' + name + '", { v }) } catch (e) { sendAsyncMessage("' + name + '", { e: String(e) }) }'), false)
    const r = await Promise.race([got, new Promise(r => win.setTimeout(() => r({ e: 'no answer from ${where}' }), 5000))]); if (r.e) throw new Error(r.e); return r.v`, expression, `${++n}`) })
  const start = conn => conn.value('[window.mozInnerScreenX * window.devicePixelRatio, window.mozInnerScreenY * window.devicePixelRatio]')
  /** The place on the screen of something in Firefox's own window or in its developer tools. */
  const place = (js, what) => poll(() => run(`const e = ${js}; if (!e) return null; const r = e.getBoundingClientRect(), w = e.ownerDocument.defaultView, d = w.devicePixelRatio; if (!r.width) return null
    return [(w.mozInnerScreenX + r.x) * d, (w.mozInnerScreenY + r.y) * d, r.width * d, r.height * d].map(Math.round)`), what)
  const mid = r => [r[0] + Math.round(r[2] / 2), r[1] + Math.round(r[3] / 2)]
  const tab = `(() => { const look = d => { const t = [...d.querySelectorAll('.devtools-tab')].find(x => /PromptPro/.test(x.textContent + x.title)); if (t) return t; for (const f of d.querySelectorAll('iframe, browser')) { try { const h = f.contentDocument && look(f.contentDocument); if (h) return h } catch {} } }; return look(doc) })()`

  const both = async say => {
    const icon = await place(button, 'the toolbar button')
    await say?.('Click PromptPro in the toolbar to open your prompts.', [icon[0] - 2, icon[1] - 2, icon[2] + 4, icon[3] + 4])
    await click(mid(icon), say ? 700 : 150)
    say?.done(); if (say) await move([1400, 420], 500)
    await poll(() => inside('side').value(`document.querySelectorAll('.prompt-card').length > 0`), 'the side panel'); await sleep(900)
    await say?.('Press F12 and choose the PromptPro tab.')
    key('F12')
    await place(tab, 'the PromptPro tab'); await sleep(say ? 1500 : 800)
    await click(mid(await place(tab, 'the PromptPro tab')), say ? 800 : 200)
    await poll(() => inside('panel').value(`!!document.getElementById('look')`), 'the open PromptPro tab'); await sleep(1000)
  }
  try {
    await both() // once before the recording, so that nothing is loaded for the first time in it
  } catch (e) {
    console.log(JSON.stringify(await run(`return { items: [...doc.querySelectorAll('#nav-bar [id]')].map(x => x.id).filter(x => /prompt|ext/i.test(x)), theme: Services.prefs.getCharPref('extensions.activeThemeID', ''), bar: doc.documentElement.getAttribute('customtitlebar') }`).catch(String)))
    shot('/out/firefox-rehearsal.png'); driver.kill(); throw e }
  shot('/out/firefox-rehearsal.png')
  key('F12'); await sleep(800); await click(mid(await place(button, 'the toolbar button')), 200); await sleep(800)
  await wd(`${s}/moz/context`, { context: 'content' }); await wd(`${s}/url`, { url }); await wd(`${s}/moz/context`, { context: 'chrome' }); await sleep(1000)
  return {
    name: 'firefox',
    open: async say => {
      await both(say)
      const view = async where => { const conn = inside(where); return frame(conn, await start(conn)) }
      return { name: 'firefox', page: await view('page'), panel: await view('panel'), side: await view('side') }
    },
    close: () => driver.kill(),
  }
}
