// Code the DevTools panel runs in the inspected page. It reads, and changes nothing the page shows.
(() => {
  // Runs before the page's own scripts, only after a click on "Reload and watch". The console is
  // handed back as it was when the watch ends, so the browser's own Console shows the right places.
  function watch(ms = 60000) {
    let list = []
    if (window.__promptproWatch) window.__promptproWatch.stop()
    try { if (window.top !== window && window.top.__promptproWatch) list = window.top.__promptproWatch.list } catch { /* another site's frame */ }
    const seen = new Map(list.map(e => [e.id, e]))
    const text = v => { try { return v instanceof Error ? `${v.name}: ${v.message}` : typeof v === 'object' && v ? JSON.stringify(v) : String(v) } catch { return 'unreadable value' } }
    const add = (kind, message, file, line) => {
      const m = text(message).slice(0, 600)
      const id = `${kind}|${m.replace(/\d+/g, '#')}|${file || ''}|${line || 0}`
      const old = seen.get(id)
      if (old) { old.count++; if (old.times.length < 50) old.times.push(Date.now()); return }
      if (list.length >= 300) return
      const e = { id, kind, message: m, file: String(file || ''), line: line || 0, count: 1, times: [Date.now()] }
      seen.set(id, e)
      list.push(e)
    }
    const onError = e => (e.target && e.target !== window && e.target.tagName
      ? add('resource', e.target.tagName, e.target.src || e.target.href) : add('error', e.message, e.filename, e.lineno))
    const onReject = e => add('rejection', e.reason)
    const onPolicy = e => add('csp', e.violatedDirective, e.blockedURI)
    addEventListener('error', onError, true)
    addEventListener('unhandledrejection', onReject)
    addEventListener('securitypolicyviolation', onPolicy)
    const own = {}
    for (const k of ['error', 'warn']) {
      own[k] = console[k]
      const f = console[k] = function (...a) { try { add(`console.${k}`, a.map(text).join(' ')) } catch { /* the page's own call still runs */ } return own[k].apply(this, a) }
      own[`${k}Ours`] = f
    }
    const stop = () => {
      removeEventListener('error', onError, true); removeEventListener('unhandledrejection', onReject); removeEventListener('securitypolicyviolation', onPolicy)
      for (const k of ['error', 'warn']) if (console[k] === own[`${k}Ours`]) console[k] = own[k]
    }
    setTimeout(stop, ms)
    Object.defineProperty(window, '__promptproWatch', { value: { list, stop }, configurable: true })
  }

  // Layout jumps and long script work since the page began. Chrome hands these over a moment later, so
  // they are collected here and picked up by the next reading. Firefox has neither, and Chrome leaves out
  // most long tasks of a page's start. So after a reload a timer, started before the page's own scripts,
  // notes how long the page did not get to run it.
  function measure(timed) {
    if (window.top !== window || window.__promptproTimes) return 1
    const kinds = (window.PerformanceObserver && PerformanceObserver.supportedEntryTypes) || []
    const m = { shifts: kinds.includes('layout-shift') ? [] : null, tasks: kinds.includes('longtask') ? [] : null, frames: [], watching: [] }
    const listen = (type, keep) => {
      if (!kinds.includes(type)) return
      const o = new PerformanceObserver(l => { for (const e of l.getEntries()) if (keep.length < 500) keep.push(e) })
      o.observe({ type, buffered: true })
      m.watching.push(o)
    }
    listen('layout-shift', m.shifts); listen('longtask', m.tasks); listen('long-animation-frame', m.frames)
    m.blocked = timed ? 0 : null
    if (timed) {
      let last = performance.now()
      m.tick = () => {
        const now = performance.now()
        if (now - last > 100 && document.visibilityState === 'visible') m.blocked += now - last - 50 // browsers slow timers of hidden pages
        last = now
      }
      m.timer = setInterval(m.tick, 50)
      setTimeout(() => clearInterval(m.timer), 60000)
    }
    Object.defineProperty(window, '__promptproTimes', { value: m, configurable: true })
    return 1
  }

  // Notes what the user does on the page, from "Record steps" until "Stop": which control was clicked, typed
  // in or chosen from, never what was typed or chosen. Clicks made by scripts are left out.
  function record(ms) {
    const KEY = 'promptpro-steps', loaded = Math.round(performance.timeOrigin)
    const CONTROLS = 'a[href],button,input,select,textarea,summary,label,[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[role=checkbox],[role=radio],[role=switch],[contenteditable]:not([contenteditable=false]),[onclick]'
    const steps = []
    let before = null, place = '', node = null, entered = 0, away = false
    const bare = () => location.href.split('#')[0]
    const squeeze = s => String(s || '').trim().replace(/\s+/g, ' ').slice(0, 40)
    const holdsText = e => e.isContentEditable || e.matches('textarea,select') || (e.matches('input') && !/^(?:button|submit|reset|image)$/.test(e.type))
    /** A label's own words, without the choices or the text of a field inside it. */
    const labelText = l => [...l.childNodes].filter(n => n.nodeType === 3 || (n.nodeType === 1 && !n.matches('input,select,textarea,button') && !n.querySelector('input,select,textarea,button'))).map(n => n.textContent).join(' ')
    const labelOf = e => squeeze(holdsText(e)
      ? (e.labels && e.labels[0] && labelText(e.labels[0])) || e.getAttribute('aria-label') || e.getAttribute('placeholder') || e.getAttribute('name')
      : e.getAttribute('aria-label') || (e.matches(CONTROLS) || !e.children.length ? e.innerText : '') || (e.matches('input') ? e.value : '') || e.title || e.querySelector('img[alt]')?.alt)
    const selectorOf = e => { const c = typeof e.className === 'string' ? e.className.trim().split(/\s+/)[0] : ''; return `${e.tagName.toLowerCase()}${e.id ? `#${CSS.escape(e.id)}` : c ? `.${CSS.escape(c)}` : ''}` }
    const moved = at => { if (bare() !== place) { place = bare(); node = null; steps.push({ kind: 'open', at: at || Date.now(), page: place, count: 1 }) } }
    const add = (kind, e) => {
      moved()
      const last = steps[steps.length - 1]
      if (e === node && last.kind === kind) { if (kind === 'click' || kind === 'Enter') last.count++; return }
      if (e === node && last.kind === 'select' && kind === 'click') return // Firefox reports the click on a list after the choice
      // Clicking into a field only leads up to typing in it, and Enter between two lines of text is part of the text.
      if (e === node && last.kind === 'click' && /^(?:type|select|file)$/.test(kind)) { last.kind = kind; return }
      if (e === node && kind === 'type' && last.kind === 'Enter' && steps[steps.length - 2]?.kind === 'type') { steps.pop(); return }
      if (steps.length >= 200) return
      node = e
      const step = { kind, at: Date.now(), page: place, count: 1, el: '', label: '', nth: '' }
      if (e && !/^(?:HTML|BODY)$/.test(e.tagName)) {
        step.el = selectorOf(e); step.label = labelOf(e)
        const like = [...e.getRootNode().querySelectorAll(step.el)].slice(0, 500).filter(x => labelOf(x) === step.label)
        if (like.length > 1) step.nth = `${like.indexOf(e) + 1} of ${like.length}`
      }
      steps.push(step)
    }
    const path = e => e.composedPath().filter(x => x.nodeType === 1)
    const own = f => e => { if (e.isTrusted) try { f(e) } catch { /* the page's own work goes on */ } }
    const heard = {
      click: own(e => {
        const all = path(e), hit = all.find(x => x.matches(CONTROLS)), link = all.find(x => x.matches('a[href]'))
        away = !!link && /^https?:/.test(link.href) && link.origin !== location.origin
        if (e.detail === 0 && Date.now() - entered < 100) return // the browser's own click after Enter
        if (hit && hit.tagName === 'LABEL' && hit.control && !hit.control.disabled) return // its field gets a click of its own
        if (hit || (all[0] && !/^(?:HTML|BODY)$/.test(all[0].tagName))) add('click', hit || all[0])
      }),
      input: own(e => { const t = path(e)[0]; if (!/^(?:checkbox|radio)$/.test(t.type)) add(t.tagName === 'SELECT' ? 'select' : t.type === 'file' ? 'file' : 'type', t) }),
      keydown: own(e => { if (/^(?:Enter|Escape)$/.test(e.key) && !e.repeat && !e.isComposing) { if (e.key === 'Enter') entered = Date.now(); add(e.key, path(e)[0]) } }),
      // The page can be gone before the tab has read the last step, so the next page of the site hands the steps over.
      pagehide: () => { if (!away) try { moved(); sessionStorage.setItem(KEY, JSON.stringify({ loaded, steps })) } catch { /* the page may not store */ } },
      pageshow: e => { if (e.persisted) { fetchBefore(); place = ''; moved() } },
    }
    const fetchBefore = () => { try { before = JSON.parse(sessionStorage.getItem(KEY)) || before; sessionStorage.removeItem(KEY) } catch { /* nothing was handed over */ } }
    const stop = () => { for (const k of Object.keys(heard)) removeEventListener(k, heard[k], true) }
    fetchBefore()
    // On a page just opened, what failed since its start belongs to it; elsewhere the recording starts now.
    moved(before || performance.now() < 3000 ? Math.max(Date.now() - performance.now(), before?.steps.at(-1)?.at || 0) : 0)
    for (const k of Object.keys(heard)) addEventListener(k, heard[k], true)
    setTimeout(stop, ms)
    Object.defineProperty(window, '__promptproSteps', { configurable: true, value: { stop, take: () => { moved(); return { page: location.href, loaded, steps, before } } } })
  }

  /** Ends a recording and takes everything it put into the page away again. */
  function unrecord() {
    if (window.__promptproSteps) window.__promptproSteps.stop()
    delete window.__promptproSteps
    if (window.__promptproWatch) window.__promptproWatch.stop()
    return 1
  }

  function read(chosen, names) {
    const px = n => Math.round(n * 10) / 10
    const name = e => {
      const label = (e.innerText || e.value && /button|submit/.test(e.type) && e.value || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 30)
      const cls = typeof e.className === 'string' && e.className.trim() ? `.${e.className.trim().split(/\s+/)[0]}` : ''
      return `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : cls}${label ? ` "${label}"` : ''}`
    }
    const rulesFor = (e, prop) => {
      const out = []
      for (const s of document.styleSheets) {
        let list
        try { list = s.cssRules } catch { continue }
        for (const r of list) {
          try { if (r.selectorText && e.matches(r.selectorText) && (!prop || r.style.getPropertyValue(prop))) out.push({ text: r.cssText.slice(0, 300), sheet: s.href || '' }) } catch { /* a selector this browser can't match */ }
        }
      }
      return out
    }
    const blame = (e, prop) => {
      if (e.style && e.style.getPropertyValue(prop)) return { rule: `style="${prop}: ${e.style.getPropertyValue(prop)}"`, sheet: '' }
      const r = rulesFor(e, prop).pop()
      return r ? { rule: r.text, sheet: r.sheet } : {}
    }
    /** A picture with far more pixels than its place shows, and a large file where the size is known. */
    const heavy = i => {
      const r = i.getBoundingClientRect(), dots = Math.max(devicePixelRatio || 1, 2), shown = r.width * r.height * dots * dots
      if (!i.naturalWidth || shown < 1 || /\.svg(?:$|\?)|^data:image\/svg/.test(i.currentSrc)) return null
      const all = i.naturalWidth * i.naturalHeight, bytes = performance.getEntriesByName(i.currentSrc).pop()?.encodedBodySize || 0
      return all / shown >= 6 && (bytes ? bytes >= 300000 : all >= 4e6) ? { fault: 'heavy', name: name(i), w: px(r.width), h: px(r.height), across: i.naturalWidth, down: i.naturalHeight, bytes } : null
    }
    const rgb = c => { const m = String(c).match(/^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/); return m && [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] }
    const light = c => { const [r, g, b] = c.map(v => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
    const paints = s => s.backgroundImage !== 'none' || (rgb(s.backgroundColor)?.[3] ?? 1) > 0
    const holds = (r, x, y) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
    /** Whether something other than the plain colour of `owner` lies behind the text: a picture, a drawn layer, a pseudo-element. */
    const layered = (e, owner) => {
      const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2
      const media = 'img,video,canvas,svg,picture,iframe,object'
      for (let p = e; p; p = p.parentElement) {
        for (const side of ['::before', '::after']) { const s = getComputedStyle(p, side); if (!/^(?:none|normal)$/.test(s.content) && paints(s)) return true }
        for (const c of [...(p.parentElement?.children || [])].slice(0, 60)) {
          if (c === p) continue
          // Text laid over a picture that has not loaded yet: its place can still be empty.
          if (/^(?:absolute|fixed)$/.test(getComputedStyle(p).position) && (c.matches(media) || c.querySelector(media))) return true
          if (!holds(c.getBoundingClientRect(), x, y)) continue
          if (c.matches(media) || paints(getComputedStyle(c)) || [...c.querySelectorAll('*')].slice(0, 300).some(d => holds(d.getBoundingClientRect(), x, y) && (d.matches(media) || paints(getComputedStyle(d))))) return true
        }
        if (p === owner && p !== document.body && getComputedStyle(p).position !== 'static') break
      }
      return false
    }
    /** Contrast of plain text on a plain colour; null where an image, a gradient or see-through colours make it unclear. */
    const contrast = e => {
      const fg = rgb(getComputedStyle(e).color)
      if (!fg || fg[3] < 1) return null
      for (let p = e; p; p = p.parentElement) {
        const s = getComputedStyle(p)
        if (s.backgroundImage !== 'none' || +s.opacity < 1) return null
        const bg = rgb(s.backgroundColor)
        if (!bg) return null
        if (bg[3] === 1) { if (layered(e, p)) return null; const [a, b] = [light(fg.slice(0, 3)), light(bg.slice(0, 3))]; return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) }
        if (bg[3] > 0) return null
      }
      return null
    }
    /** Whether some of the text is drawn and some is cut off. Text moved away as a whole belongs to an icon. */
    const cut = e => {
      const box = e.getBoundingClientRect(), walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
      for (let n = walk.nextNode(), i = 0; n && i < 50; n = walk.nextNode(), i++) {
        if (!n.data.trim()) continue
        const s = getComputedStyle(n.parentElement)
        if (s.visibility !== 'visible' || !+s.opacity) continue
        const range = document.createRange()
        range.selectNodeContents(n)
        for (const r of range.getClientRects()) if (r.right > box.left + 2 && r.left < box.right - 2 && (r.right > box.right + 4 || r.left < box.left - 4)) return true
      }
      return false
    }
    const ASKS = /cookie|consent|privacy|gdpr|datenschutz|confidentialit|privacidad|onetrust|didomi|usercentrics|cmp/i
    const inside = (e, test) => { for (let p = e; p && p !== document.body; p = p.parentElement) if (test(p, getComputedStyle(p))) return p; return null }
    /** Whether an element is drawn at this point at all: not inside something see-through, inert or cut off there. */
    const drawn = (e, x, y) => !inside(e, (p, s) => !+s.opacity || p.inert || p.getAttribute('aria-hidden') === 'true' || (p !== e && s.display !== 'inline' && s.overflow !== 'visible' && !holds(p.getBoundingClientRect(), x, y)))
    /** What keeps clicks from an element for good, or null. A dialog, a menu or a bar that scrolling moves away does not. */
    function cover(e) {
      let by = null
      for (const r of [...e.getClientRects()].slice(0, 3)) {
        if (r.width < 2 || r.height < 2) continue
        for (const [a, b] of [[0.5, 0.5], [0.25, 0.5], [0.75, 0.5], [0.5, 0.25], [0.5, 0.75]]) {
          const x = r.left + r.width * a, y = r.top + r.height * b
          if (x <= 0 || y <= 0 || x >= innerWidth || y >= innerHeight) continue
          if (!drawn(e, x, y)) return null
          const top = document.elementFromPoint(x, y)
          if (!top || top === e || e.contains(top) || top.contains(e) || (e.labels && [...e.labels].some(l => l.contains(top)))) return null
          const link = top.closest('a[href]')
          if (link && link.href === e.href) return null
          by ||= top
        }
      }
      if (!by || e.matches('a[href^="#"]')) return null // links that jump within the page are often shown on focus only
      // A consent window, also one drawn in a part of the page that cannot be looked into.
      for (let p = by; p && p !== document.body && !p.contains(e); p = p.parentElement) if (ASKS.test(`${p.id} ${typeof p.className === 'string' ? p.className : ''}`)) return null
      // Slides and tickers stack their entries in one place and show one at a time.
      let a = e, b = by
      while (a.parentElement && !a.parentElement.contains(by)) a = a.parentElement
      while (b.parentElement && b.parentElement !== a.parentElement) b = b.parentElement
      if (a !== e.ownerDocument.body && a.tagName === b.tagName && a.className === b.className && a.className) return null
      let layer = null
      for (let p = by; p && !p.contains(e); p = p.parentElement) if (/^(?:fixed|sticky)$/.test(getComputedStyle(p).position) || p.matches('dialog,[role=dialog],[role=alertdialog],[aria-modal=true]')) layer = p
      // A window of another site, such as a sign-in offer, and a bubble with its own buttons can be closed.
      if (layer && (layer.matches('iframe') || layer.querySelector('iframe'))) return null
      if (!layer) {
        for (let p = by; p && !p.contains(e); p = p.parentElement) if (getComputedStyle(p).position === 'absolute' && +getComputedStyle(p).zIndex > 0 && p.querySelector('button,a[href]')) return null
        return { by, fixed: false }
      }
      if (layer.matches('dialog,[role=dialog],[role=alertdialog],[aria-modal=true]') || layer.querySelector('dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true]')) return null
      if (ASKS.test(`${layer.id} ${layer.className} ${(layer.innerText || '').slice(0, 600)}`)) return null
      const r = layer.getBoundingClientRect(), large = r.width * r.height >= innerWidth * innerHeight * 0.25
      // A large layer that can be seen was put there to be answered first. One that cannot be seen is a fault.
      if (large) return layer.matches('img,iframe,video') || paints(getComputedStyle(layer)) || (layer.innerText || '').trim() || [...layer.querySelectorAll('*')].slice(0, 100).some(c => paints(getComputedStyle(c)) || c.matches('img,iframe,video')) ? null : { by, fixed: true }
      // A small one is in the way only where scrolling cannot bring the element out from under it.
      if (inside(e, (_p, s) => s.position === 'fixed')) return { by, fixed: true }
      const page = document.scrollingElement || document.documentElement, own = e.getBoundingClientRect()
      const up = page.scrollHeight - innerHeight - page.scrollTop, down = page.scrollTop
      return own.bottom - r.top <= up || r.bottom - own.top <= down ? null : { by, fixed: true }
    }
    /** Whether an element that takes no clicks looks as if it should: on show, not switched off, not the page one is on. */
    function deaf(e) {
      const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2
      if (!drawn(e, x, y) || inside(e, p => p.matches('[aria-disabled=true],[disabled],[aria-current]:not([aria-current=false]),.disabled,.is-disabled,.selected,.active,.current'))) return false
      if (e.href && e.href.split('#')[0] === location.href.split('#')[0]) return false
      const top = document.elementFromPoint(x, y)
      return !!top && top.contains(e)
    }
    /** Whether what is clicked is the place around the element: it holds nothing else and shows a pointer, as a calendar's arrows do. */
    const lent = e => { const p = e.parentElement, r = p.getBoundingClientRect(); return p.children.length === 1 && r.width >= 8 && r.height >= 8 && getComputedStyle(p).cursor === 'pointer' && p.innerText.trim() === e.innerText.trim() }
    /** Whether an element without a size still shows its contents, which then take the clicks for it. */
    const spills = (e, s) => {
      if (s.display !== 'contents' && s.overflow !== 'visible') return false
      const range = document.createRange()
      range.selectNodeContents(e)
      return [...range.getClientRects()].some(r => r.width >= 1 && r.height >= 1 && drawn(e, r.left + r.width / 2, r.top + r.height / 2))
    }
    function faults(e, picked) {
      const r = e.getBoundingClientRect(), s = getComputedStyle(e), out = [], base = { name: name(e), w: px(r.width), h: px(r.height) }
      const gone = s.display === 'none' ? 'display' : s.visibility !== 'visible' ? 'visibility' : +s.opacity === 0 ? 'opacity' : ''
      // Part of something closed, such as a menu: not drawn, which is not the same as having no size.
      if (!gone && !e.getClientRects().length && s.display !== 'contents') return picked ? [{ ...base, fault: 'hidden', why: 'something around it is not displayed' }] : []
      if (gone) return picked ? [{ ...base, fault: 'hidden', why: `${gone} is ${s[gone]}`, ...blame(e, gone) }] : []
      const words = (e.innerText || '').trim()
      if ((r.width < 1 || r.height < 1) && (spills(e, s) || (!picked && lent(e)))) return []
      if (s.display === 'contents') return picked ? [{ ...base, fault: 'hidden', why: 'something around it is not displayed' }] : []
      if (r.width < 1 || r.height < 1) return picked || (words && e.matches('button')) ? [{ ...base, fault: 'empty', ...blame(e, r.width < 1 ? 'width' : 'height') }] : []
      // Text for screen readers is squeezed into a dot on purpose.
      const forReaders = r.width <= 2 || r.height <= 2 || /^(?:rect\((?:0|1)px[, ]+(?:0|1)px[, ]+(?:0|1)px[, ]+(?:0|1)px\)|inset\((?:50|100)%.*\))$/.test(s.clip !== 'auto' ? s.clip : s.clipPath)
      if (forReaders && !picked) return out
      if (words && e.scrollWidth > e.clientWidth + 1 && e.clientWidth && /hidden|clip/.test(s.overflowX) && s.textOverflow !== 'ellipsis' && r.right > 0 && r.bottom + scrollY > 0 && cut(e)) out.push({ ...base, needs: e.scrollWidth, fault: 'clipped', ...blame(e, 'width') })
      if (e.tagName === 'IMG') { const big = heavy(e); if (big) out.push(big) }
      if (e.disabled) return out
      const x = r.left + r.width / 2, y = r.top + r.height / 2
      if (e.matches('a[href],button,input,select,textarea') && x > 0 && y > 0 && x < innerWidth && y < innerHeight) {
        if (s.pointerEvents === 'none') { if (picked || deaf(e)) out.push({ ...base, fault: 'noevents', ...blame(e, 'pointer-events') }) }
        else {
          const c = cover(e)
          if (c) out.push({ ...base, fault: 'covered', by: name(c.by), fixed: c.fixed })
        }
      }
      const c = words && !e.children.length ? contrast(e) : null
      if (c !== null && c < (picked ? 4.5 : 2)) out.push({ ...base, fault: 'contrast', ratio: c, ...blame(e, 'color') })
      if (e.matches('button,a[href]') && !words && !e.getAttribute('aria-label') && !e.getAttribute('aria-labelledby') && !e.title && !e.querySelector('img[alt]:not([alt=""]),svg title')) out.push({ ...base, fault: 'unlabelled' })
      return out
    }
    const skeleton = e => { // the element's tag and structure; form values and long texts stay out
      const c = e.cloneNode(true)
      for (const n of [c, ...c.querySelectorAll('*')]) {
        for (const a of [...n.attributes]) if (!/^(?:id|class|type|role|disabled|hidden|href|src|for|name|style|aria-[\w-]+)$/.test(a.name)) n.removeAttribute(a.name)
        if (/^(?:TEXTAREA|SCRIPT|STYLE)$/.test(n.tagName)) n.textContent = ''
      }
      return c.outerHTML.slice(0, 1500)
    }
    const elements = [], picked = chosen && chosen.nodeType === 1 && chosen.isConnected && !/^(?:HTML|BODY)$/.test(chosen.tagName) ? chosen : null
    for (const e of [...document.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,label,p,h1,h2,h3')].slice(0, 1500)) {
      if (e === picked || elements.length >= 40) continue
      try { elements.push(...faults(e, false)) } catch { /* skip an element that cannot be read */ }
    }
    for (const i of [...document.images].slice(0, 500)) if (i.complete && i.currentSrc && !i.naturalWidth && !/\.svg(?:$|\?)/.test(i.currentSrc) && elements.length < 60) elements.push({ fault: 'image', name: name(i), src: i.currentSrc })
    for (const i of [...document.images].slice(0, 500)) { const big = elements.length < 60 && i !== picked && heavy(i); if (big) elements.push(big) }
    // The elements of an earlier check, measured again. Several can share a name; a fault in one counts.
    const again = {}
    if (names.length) {
      for (const e of [...document.querySelectorAll('body *')].slice(0, 5000)) {
        const n = name(e)
        if (!names.includes(n)) continue
        const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2
        try {
          const one = { w: px(r.width), ratio: contrast(e), inView: x > 0 && y > 0 && x < innerWidth && y < innerHeight, faults: faults(e, true).map(f => ({ fault: f.fault })) }
          const old = Object.hasOwn(again, n) ? again[n] : null
          again[n] = !old ? one : { ...(one.faults.length > old.faults.length ? one : old), ratio: old.ratio && one.ratio ? Math.min(old.ratio, one.ratio) : old.ratio || one.ratio, inView: old.inView && one.inView, faults: [...old.faults, ...one.faults] }
        } catch { /* it stays unseen */ }
      }
    }
    const w = window.__promptproWatch
    /** Names of stored items whose text cannot be right, and how full the storage is. Values stay here. */
    const stored = (where, box) => {
      const out = { where, broken: [], names: [], size: 0, largest: '' }
      let most = 0
      for (let i = 0; i < Math.min(box.length, 500); i++) {
        const key = box.key(i), v = box.getItem(key) || '', size = key.length + v.length
        out.size += size
        out.names.push(key.slice(0, 80))
        if (size > most) { most = size; out.largest = key.slice(0, 80) }
        let why = /^(?:\[object \w+\]|undefined|NaN)$/.exec(v)?.[0] || ''
        if (!why && /^(?:\{\s*"|\[\s*[{"])/.test(v) && v.length < 1e6) { try { JSON.parse(v) } catch { why = 'unfinished JSON' } }
        if (why && out.broken.length < 10) out.broken.push({ name: key.slice(0, 80), why })
      }
      return out
    }
    const storage = []
    for (const [where, box] of [['localStorage', () => localStorage], ['sessionStorage', () => sessionStorage]]) { try { storage.push(stored(where, box())) } catch { /* the page may not use it */ } }
    const times = window.__promptproTimes, nav = performance.getEntriesByType('navigation')[0]
    const timing = { firstAnswer: nav && nav.responseStart > 0 ? Math.round(nav.responseStart - nav.requestStart) : null, jump: null, jumped: '', busy: null, by: '' }
    if (times) {
      times.watching.forEach(o => o.disconnect())
      clearInterval(times.timer)
      if (times.shifts) {
        // As browsers count it: jumps close together add up, and those right after input don't count.
        let sum = 0, start = 0, last = 0, big = 0
        timing.jump = 0
        for (const e of times.shifts.filter(x => !x.hadRecentInput)) {
          if (e.startTime - last > 1000 || e.startTime - start > 5000) { sum = 0; start = e.startTime }
          last = e.startTime
          sum += e.value
          if (sum > timing.jump) timing.jump = sum
          const n = (e.sources || []).map(x => x.node).find(x => x && x.nodeType === 1)
          if (n && e.value > big) { big = e.value; timing.jumped = name(n) }
        }
      }
      const told = Math.max((times.tasks || []).reduce((n, e) => n + Math.max(0, e.duration - 50), 0), times.frames.reduce((n, e) => n + (e.blockingDuration || 0), 0))
      // Nothing told and nothing timed is not "none": it was not measured.
      if (told || times.blocked !== null) {
        timing.busy = Math.round(Math.max(told, times.blocked || 0))
        const worst = times.frames.flatMap(f => f.scripts || []).sort((a, b) => b.duration - a.duration)[0]
        timing.by = worst ? worst.sourceURL || '' : ''
      }
      delete window.__promptproTimes
    }
    // Plain http files a secure page may not load. Pictures are left out: browsers fetch those over https.
    const near = /^http:\/\/(?:localhost|127\.|\[::1\]|[^/]*\.localhost)/i
    const insecure = location.protocol !== 'https:' ? [] : [...document.querySelectorAll('script[src],link[rel~=stylesheet][href],iframe[src]')].map(e => [e.tagName, e.src || e.href]).filter(([, u]) => /^http:/i.test(u) && !near.test(u)).slice(0, 10).map(([tag, url]) => ({ tag, url }))
    return {
      page: location.href,
      loaded: Math.round(performance.timeOrigin),
      elements,
      again,
      timing,
      storage,
      insecure,
      selected: picked && { html: skeleton(picked), faults: faults(picked, true), rules: rulesFor(picked).slice(-6).map(r => r.text) },
      errors: w ? w.list.slice(0, 300) : null,
      frames: [...document.querySelectorAll('iframe')].filter(f => { try { return !f.contentDocument } catch { return true } }).length,
      // Frames of this site that the browser did not let the watch into.
      quietFrames: w ? [...document.querySelectorAll('iframe')].filter(f => { try { return f.contentDocument && f.contentWindow.location.href !== 'about:blank' && !f.contentWindow.__promptproWatch } catch { return false } }).length : 0,
      // Requests from before DevTools opened: address, status and time only.
      earlier: performance.getEntriesByType('resource').slice(-300).map(e => ({ url: e.name, started: Math.round(performance.timeOrigin + e.startTime), status: e.responseStatus || 0, ms: Math.round(e.duration), type: e.initiatorType })),
    }
  }

  const missing = 'typeof $0 === "undefined" ? null : $0'
  const RECORD_MS = 600000
  self.PromptProPage = { RECORD_MS, unrecord: `(${unrecord})()`,
    // Starts the recording where it is not running yet, such as on a page just opened, and returns what there is so far.
    steps: `(() => { if (!window.__promptproSteps) { (${watch})(${RECORD_MS}); (${record})(${RECORD_MS}) } return { ...window.__promptproSteps.take(), errors: window.__promptproWatch.list } })()`,
    measure: `(${measure})()`, watch: `(${watch})();(${measure})(true)`, read: names => `(${read})(${missing}, ${JSON.stringify(names || [])})`, stop: 'window.__promptproWatch && window.__promptproWatch.stop(), 1' }
})()
