// The PromptPro tab in the browser's developer tools. It reads the inspected page, lists likely causes
// and writes a prompt. It calls no AI and sends nothing; page text is only ever set as plain text.
const { causes, compare, promptText, intoPrompt } = self.PromptProEngine
const { inspectedWindow, network, panels } = chrome.devtools
const $id = id => document.getElementById(id)
const firefox = typeof network.getHAR === 'function' && /Firefox\//.test(navigator.userAgent)
const browserName = navigator.userAgent.match(/(?:Firefox|Edg|Chrome)\/\d+/)?.[0].replace('/', ' ').replace('Edg ', 'Edge ') || ''
const WATCH_MS = 4000

let requests = []
let shown = null // { readings, rows }
let first = null // the check that "Check again" compares with: { page, rows, watched, at }
let still = [] // what the last change did not fix
let comparing = false // whether the question about loading the page is for "Check again"
let mine = [] // the user's prompts
let busy = false
let lastSaved = '' // so that a second click does not save the same text twice
let turn = 0

document.documentElement.classList.toggle('light', panels.themeName !== 'dark')

const sleep = ms => new Promise(r => setTimeout(r, ms))
const say = text => { $id('state').textContent = text }

/** Runs code in the page and returns its value. Firefox answers with a promise of [value, error], Chrome with a callback. */
async function inPage(code) {
  const asked = firefox
    ? globalThis.browser.devtools.inspectedWindow.eval(code).catch(() => {
      // After some page changes in one tab, Firefox keeps asking a page that is gone, until its tools are reopened.
      throw new Error('Firefox lost its connection to this page. Close the developer tools and open them again.')
    })
    : new Promise(done => inspectedWindow.eval(code, (value, error) => done([value, error])))
  const late = new Promise((_done, fail) => setTimeout(() => fail(new Error('The page did not answer.')), 10000))
  const [value, error] = await Promise.race([asked, late])
  if (error?.isError || error?.isException) throw new Error('This page cannot be read. The browser protects some of its own pages.')
  return value
}

window.addEventListener('message', event => {
  if (event.origin !== location.origin || !event.data?.promptpro) return
  requests = event.data.requests
  if (event.data.promptpro === 'navigated' && !busy && shown) say('The page changed. Check it again.')
})

function item(row) {
  const li = document.createElement('li')
  const label = document.createElement('label')
  const box = document.createElement('input')
  box.type = 'checkbox'
  box.checked = row.ticked
  box.addEventListener('change', () => { row.ticked = box.checked; write() })
  const words = document.createElement('span')
  const title = document.createElement('b')
  title.textContent = row.title
  const detail = document.createElement('small')
  // The browser's own tool that shows more about it.
  const tool = row.where === 'storage' ? (firefox ? 'Storage' : 'Application') : row.where
  detail.textContent = tool ? `${row.detail} (more in ${tool})` : row.detail
  words.append(title, detail)
  const count = document.createElement('span')
  count.textContent = row.count > 1 ? `× ${row.count.toLocaleString('en-US')}` : ''
  label.append(box, words, count)
  li.append(label)
  return li
}

function group(id, rows, name) {
  $id(`${id}-box`).hidden = !rows.length
  $id(`${id}-box`).querySelector('summary').textContent = `${name} (${rows.length})`
  $id(id).replaceChildren(...rows.slice(0, 20).map(item))
}

function write() {
  const { readings, rows } = shown
  const ticked = [...rows.site, ...rows.minor, ...rows.elsewhere].filter(r => r.ticked)
  const report = promptText(ticked, { page: readings.page, selected: readings.selected, browser: browserName, still })
  const chosen = mine.find(p => p.id === $id('mine').value)
  $id('text').value = chosen ? intoPrompt(chosen.text, report) : report
  $id('copy').disabled = $id('save').disabled = false
}

function show(readings, watched) {
  const rows = causes(readings)
  const all = rows.site
  rows.site = all.slice(0, 8)
  rows.minor = [...all.slice(8), ...rows.minor]
  rows.site.forEach((r, i) => { r.ticked = i < 3 })
  shown = { readings, rows }
  const errors = [...rows.site, ...rows.minor, ...rows.elsewhere].reduce((n, r) => n + r.count, 0)
  $id('summary').textContent = rows.site.length
    ? `${rows.site.length} likely ${rows.site.length === 1 ? 'cause' : 'causes'}${errors > rows.site.length ? `, from ${errors.toLocaleString('en-US')} findings` : ''}`
    : 'No fault found by these checks.'
  $id('site').replaceChildren(...rows.site.map(item))
  group('elsewhere', rows.elsewhere, 'Probably not this site')
  group('minor', rows.minor, 'Less likely')
  const limits = []
  if (!watched) limits.push('Errors and long-running scripts are not included: use Reload and watch to record them.')
  if (watched) limits.push('Requests still waiting for an answer after 4 seconds are not listed; choose What\'s wrong here? again later to include them.')
  if (watched && readings.quietFrames) limits.push(`Errors inside ${readings.quietFrames} embedded ${readings.quietFrames === 1 ? 'frame' : 'frames'} are not recorded.`)
  if (readings.frames) limits.push(`${readings.frames} embedded ${readings.frames === 1 ? 'frame' : 'frames'} from another site could not be read.`)
  if (firefox) limits.push('Firefox does not say why a request got no answer, and does not report layout jumps.')
  $id('limits').textContent = limits.join(' ')
  write()
}

const WORDS = { fixed: 'Fixed', gone: 'Gone', still: 'Still there', unseen: 'Not seen', new: 'New' }

function showResult(result) {
  $id('result-box').hidden = !result.length
  $id('result').replaceChildren(...result.map(r => {
    const li = document.createElement('li')
    const tag = document.createElement('span')
    tag.className = `tag ${r.state}`
    tag.textContent = WORDS[r.state]
    const words = document.createElement('span')
    const title = document.createElement('b')
    title.textContent = r.title
    const detail = document.createElement('small')
    detail.textContent = r.detail
    words.append(title, detail)
    li.append(tag, words)
    return li
  }))
}

const pathOf = url => { try { const u = new URL(url); return u.origin + u.pathname } catch { return String(url) } }

async function look(watched, from = 0, again = false) {
  const names = again ? first.rows.filter(r => r.kind === 'element' && r.name).map(r => r.name) : []
  await inPage(self.PromptProPage.measure)
  await sleep(150) // the browser hands over its earlier measurements a moment later
  const now = await inPage(self.PromptProPage.read(names))
  if (!now || typeof now !== 'object') throw new Error('This page cannot be read.')
  if (self.catchUp) requests = await self.catchUp()
  // Requests DevTools saw say more than the page's own list, which also has those from before.
  const seen = requests.filter(r => r.started >= from) // not those of the page before a reload
  const known = new Set(seen.map(r => r.url))
  const early = (now.earlier || []).filter(e => !known.has(e.url) && (e.status >= 400 || e.ms >= 2000))
    .map(e => ({ ...e, method: 'GET', type: { script: 'script', link: 'style', css: 'style', img: 'image', fetch: 'fetch', xmlhttprequest: 'fetch' }[e.type] || 'other' }))
  const readings = { ...now, requests: [...seen, ...early], errors: now.errors || [] }
  if (again) {
    if (pathOf(now.page) !== pathOf(first.page)) throw new Error('This is another page than the one checked first.')
    // Every request since then, good ones too: a good answer is what shows a repair.
    const since = [...seen, ...(now.earlier || [])].filter(r => r.started >= first.at)
    const result = compare(first.rows, { ...readings, requests: since.map(r => ({ method: 'GET', ...r })), sameLoad: now.loaded === first.loaded, errors: watched ? readings.errors : null })
    still = result.filter(r => r.state === 'still').map(r => r.title)
    show(readings, watched)
    showResult(result)
    return
  }
  still = []
  showResult([])
  show(readings, watched || !!now.errors)
  first = { page: now.page, loaded: now.loaded, rows: shown.rows.site, watched, at: Date.now() }
}

/** Runs one check at a time; the newest click wins. */
async function check(work, text) {
  const own = ++turn
  busy = true
  $id('look').disabled = $id('watch').disabled = $id('again').disabled = true
  say(text)
  try {
    await work()
    if (own === turn) say('')
  } catch (error) {
    if (own === turn) say(error.message)
  } finally {
    if (own === turn) { busy = false; $id('look').disabled = $id('watch').disabled = false; $id('again').disabled = !first }
  }
}

$id('look').addEventListener('click', () => { $id('ask').hidden = true; check(() => look(false), 'Reading the page…') })
const askToLoad = again => { comparing = again; $id('ask-yes').textContent = again ? 'Reload and compare' : 'Reload and watch'; $id('ask').hidden = false; $id('ask-yes').focus() }
$id('watch').addEventListener('click', () => askToLoad(false))
$id('again').addEventListener('click', () => {
  if (first.watched) askToLoad(true)
  else { $id('ask').hidden = true; check(() => look(false, 0, true), 'Reading the page…') }
})
$id('ask-no').addEventListener('click', () => { $id('ask').hidden = true; $id(comparing ? 'again' : 'watch').focus() })
$id('ask-yes').addEventListener('click', () => {
  const again = comparing
  $id('ask').hidden = true
  check(async () => {
    const loaded = new Promise(done => {
      const heard = () => { network.onNavigated.removeListener(heard); done(true) }
      network.onNavigated.addListener(heard)
      setTimeout(() => { network.onNavigated.removeListener(heard); done(false) }, 20000)
    })
    await inPage('1') // says so when the page cannot be read, before anything is loaded again
    const from = Date.now()
    inspectedWindow.reload({ injectedScript: self.PromptProPage.watch })
    if (!await loaded) throw new Error('The page did not load again within 20 seconds.')
    await sleep(WATCH_MS)
    await look(true, from, again)
    await inPage(self.PromptProPage.stop)
  }, 'Loading the page and watching for 4 seconds…')
})

$id('mine').addEventListener('change', () => { if (shown) { write() } })

$id('copy').addEventListener('click', () => {
  // The clipboard API is closed to developer tools panels, so the text is copied as a selection.
  $id('text').select()
  say(document.execCommand('copy') ? 'Copied.' : 'The browser did not allow copying. Select the text and copy it.')
})

$id('save').addEventListener('click', async () => {
  const text = $id('text').value
  if (text === lastSaved) { say('Already saved, in Debugging.'); return }
  $id('save').disabled = true
  try {
    const saved = await chrome.runtime.sendMessage({ action: 'SAVE_PROMPT', prompt: { text, category: 'Debugging' } })
    if (!saved?.success) throw new Error(saved?.error)
    lastSaved = text
    chrome.runtime.sendMessage({ action: 'PROMPTS_CHANGED' }).catch(() => {}) // an open side panel shows it now
    say(saved.isNative ? 'Saved to PromptPro, in Debugging.' : 'Saved in this browser. PromptPro gets it when the app is running.')
  } catch (error) {
    say(`Not saved. ${error?.message || 'The extension did not answer.'}`)
  }
  $id('save').disabled = false
})

chrome.runtime.sendMessage({ action: 'LIST_PROMPTS' }).then(reply => {
  mine = (reply?.prompts || []).slice(0, 300)
  $id('mine').append(...mine.map(p => {
    const option = document.createElement('option')
    option.value = p.id
    option.textContent = p.text.replace(/\s+/g, ' ').slice(0, 60)
    return option
  }))
}).catch(() => {})
