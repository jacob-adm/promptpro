// Loaded when the browser's developer tools open. Adds the PromptPro tab and notes requests from then
// on, so they are there when the tab is opened. It listens only: it sends no request itself.
const net = chrome.devtools.network
const views = new Set() // open PromptPro tabs
let requests = []
let since = 0 // requests that started earlier belong to the page before
let shown = '' // the address of the open page
let held = null // while steps are recorded, requests are kept from this time on, across pages
const oldest = () => held ?? since
const noHash = url => String(url).split('#')[0]

const header = (list, name) => (list || []).find(h => h.name.toLowerCase() === name)?.value

function kind(q) {
  const dest = header(q.request.headers, 'sec-fetch-dest')
  const type = String(q._resourceType || dest || '')
  if (/^(?:xhr|fetch|empty)$/.test(type)) return 'fetch'
  if (/style/.test(type)) return 'style'
  if (/^(?:iframe|frame|document)$/.test(type)) return dest === 'iframe' ? 'frame' : 'document'
  if (type) return type
  const file = new URL(q.request.url).pathname
  return /\.m?js$/.test(file) ? 'script' : /\.css$/.test(file) ? 'style' : /\.(?:png|jpe?g|gif|svg|webp|ico)$/.test(file) ? 'image' : 'fetch'
}

/** The names of what was posted. The values are never kept. */
function fieldNames(post) {
  if (!post) return []
  if (post.params?.length) return post.params.map(p => p.name)
  try { return Object.keys(JSON.parse(post.text)).filter(k => !/^\d+$/.test(k)) } catch { /* not JSON */ }
  return /^[\w.[\]-]+=/.test(post.text || '') ? [...new URLSearchParams(post.text).keys()] : []
}

function decode(text) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text) || text.length % 4) return text
  try { return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(text), c => c.charCodeAt(0))) } catch { return text }
}

const bodyOf = q => new Promise(done => {
  setTimeout(() => done(''), 3000)
  try { q.getContent(text => done(decode(String((Array.isArray(text) ? text[0] : text) ?? '')).slice(0, 4000))) } catch { done('') }
})

/** Why browsers refuse a cookie with these attributes, or ''. Its value is dropped here. */
function cookie(line, url) {
  const [pair, ...rest] = line.split(';')
  const name = pair.includes('=') ? pair.slice(0, pair.indexOf('=')).trim() : ''
  const has = Object.fromEntries(rest.map(x => { const [k, ...v] = x.split('='); return [k.trim().toLowerCase(), v.join('=').trim()] }))
  const host = url.hostname, domain = (has.domain || '').replace(/^\./, '').toLowerCase()
  const secure = 'secure' in has, near = /^(?:localhost|127\.\d+\.\d+\.\d+|\[::1\])$|\.localhost$/.test(host)
  const why = domain && host !== domain && !host.endsWith(`.${domain}`) ? 'its Domain is another site'
    : /^none$/i.test(has.samesite || '') && !secure ? 'SameSite=None needs Secure'
      : /^__(?:Secure|Host)-/i.test(name) && !secure ? 'its name needs Secure'
        : /^__Host-/i.test(name) && (domain || has.path !== '/') ? 'its name needs Path=/ and no Domain'
          : secure && url.protocol === 'http:' && !near ? 'Secure needs an https page' : ''
  return { name, why }
}
const cookiesOf = q => (q.response.headers || []).filter(h => h.name.toLowerCase() === 'set-cookie')
  .flatMap(h => h.value.split('\n')).slice(0, 20).map(line => cookie(line, new URL(q.request.url))).filter(c => c.name)

/** What the answer says about other sites: 'missing', 'any', or the site it names. */
const allowed = q => {
  const value = header(q.response.headers, 'access-control-allow-origin')
  return value === undefined ? 'missing' : value.trim() === '*' ? 'any' : value.trim().slice(0, 200)
}

const post = message => {
  for (const w of views) { try { w.postMessage(message, location.origin) } catch { views.delete(w) } }
}

/** Chrome reports a refused cross-site request at first without its answer. A moment later the answer is there. */
const later = q => new Promise(done => setTimeout(() => net.getHAR(log => done(log?.entries?.find(e => e.request.url === q.request.url && e.startedDateTime === q.startedDateTime) || q)), 400))

/** The time until the answer began, for a request that has not ended: a stream that stays open is not slow. */
const answered = q => Math.round(['send', 'wait'].reduce((sum, k) => sum + Math.max(0, q.timings?.[k] || 0), 0))

/** The time spent on the request itself. Waiting in the browser's own queue is not the server's doing. */
const spent = q => Math.round(Math.max(0, q.time - ['blocked', 'dns', 'connect'].reduce((sum, k) => sum + Math.max(0, q.timings?.[k] || 0), 0)))

/** Notes a request, once. `ended` is false for one whose answer the page has not read to the end. */
async function note(q, ended = true) {
  const started = +new Date(q.startedDateTime)
  const status = q.response.status
  const entry = {
    method: q.request.method, url: q.request.url, status, ms: ended ? spent(q) : answered(q), started, ended, type: kind(q),
    mode: header(q.request.headers, 'sec-fetch-mode') || '', error: q.response._error || '',
    allowOrigin: header(q.response.headers, 'access-control-allow-origin') !== undefined,
    fields: status >= 400 ? fieldNames(q.request.postData) : [],
    failed: status === 0,
    from: header(q.request.headers, 'origin') || header(q.request.headers, 'referer') || '',
    allows: allowed(q), withCookies: header(q.request.headers, 'cookie') !== undefined, cookies: cookiesOf(q),
    mime: String(header(q.response.headers, 'content-type') || '').split(';')[0].trim().toLowerCase(),
  }
  // Chrome gives the reason; an answer that is there but was kept from the page is a blocked one.
  if (status > 0 && /ERR_FAILED/.test(entry.error)) { entry.allowOrigin = false; entry.mode = 'cors'; entry.refused = true }
  const known = requests.findIndex(r => !r.ended && r.started === started && r.url === entry.url && r.method === entry.method)
  if (known >= 0) requests[known] = entry
  else requests.push(entry)
  // After a reload the browser can report the page's own request only after it says the page was opened. Until then
  // the request of the page before, with the same address, was taken for it.
  if (entry.type === 'document' && noHash(entry.url) === shown && started > since) {
    since = started
    requests = requests.filter(r => r.started >= oldest())
  }
  if (requests.length > 1000) requests = requests.slice(-800)
  if (status >= 400 && entry.type === 'fetch') entry.body = await bodyOf(q)
  post({ promptpro: 'requests', requests })
}

net.onRequestFinished.addListener(async q => {
  const started = +new Date(q.startedDateTime)
  if (started < oldest()) return
  if (!q.response.status && /ERR_FAILED/.test(q.response._error || '')) q = await later(q)
  if (started < oldest()) return
  await note(q)
})

/**
 * Chrome reports a request as finished only when the page has read its answer. Code that looks at the status
 * alone never does, so such a request is taken from the browser's own list. The tab asks for this before it reads.
 */
async function catchUp() {
  const log = await Promise.race([new Promise(done => net.getHAR(done)), new Promise(done => setTimeout(done, 2000))])
  const key = (url, method, started) => `${started} ${method} ${url}`
  const known = new Set(requests.map(r => key(r.url, r.method, r.started)))
  const missed = (log?.entries || []).filter(q => {
    const started = +new Date(q.startedDateTime)
    return q.response?.status > 0 && started >= oldest() && !known.has(key(q.request.url, q.request.method, started))
  })
  // The text of an answer can take long to come, or never does: what is known is enough by then.
  await Promise.race([Promise.all(missed.slice(-200).map(q => note(q, false))), new Promise(done => setTimeout(done, 700))])
  return requests
}

net.onNavigated.addListener(url => {
  shown = noHash(url)
  const page = requests.findLast(r => r.type === 'document' && noHash(r.url) === shown)
  since = page ? page.started : Date.now() - 1000
  requests = requests.filter(r => r.started >= oldest())
  post({ promptpro: 'navigated', requests })
})

function attach(view) {
  views.add(view)
  view.catchUp = catchUp
  view.hold = on => {
    held = on ? since : null
    requests = requests.filter(r => r.started >= oldest())
    post({ promptpro: 'requests', requests })
  }
  view.postMessage({ promptpro: 'requests', requests }, location.origin)
}

chrome.devtools.panels.create('PromptPro', '/icons/16x16.png', '/devtools/panel.html', panel => {
  panel.onShown.addListener(attach)
})
