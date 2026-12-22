// Shared by the screenshot suites: the page scripts that still a screen and find a marker's control, and
// the annotated copy, rendered by Chromium from the screenshot and its notes.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { decode, encode } from './png.mjs'

export const OUT = join(process.env.E2E_ARTIFACTS ?? '/tmp', 'screenshots')
export const THEMES = ['light', 'dark']

// No motion, no toasts, no caret, no focus ring left from the last click, and the page at the top.
export const STILL = `
  if (!document.getElementById('shots-still')) {
    const s = document.createElement('style'); s.id = 'shots-still'
    s.textContent = '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}[data-sonner-toaster]{display:none!important}'
    document.head.appendChild(s)
  }
  if (arguments[0] && document.activeElement && document.activeElement.blur) document.activeElement.blur()
  // A shot that scrolled to the part it shows passes false here to keep its place.
  if (arguments[1] !== false) window.scrollTo(0, 0)
  return true`

// Finds each marker's control and returns its box in CSS pixels, or the reason it was not found.
// A marker names a control by css, by text (its visible text, aria-label or placeholder, exactly), or
// both; `nth` picks among several matches, `up` widens to an ancestor, `closest` to the nearest
// ancestor matching a selector. Among elements whose text matches, the innermost wins, a control first.
export const FIND = `
  const vis = el => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el)
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && r.bottom > 0 && r.top < innerHeight && r.left < innerWidth }
  const norm = s => (s || '').replace(/\\s+/g, ' ').trim()
  const control = 'button, a[href], input, textarea, select, [role=button], [role=tab], [role=switch], [role=checkbox]'
  return arguments[0].map(m => {
    let found = [...document.querySelectorAll(m.css || (m.within ? m.within + ' *' : 'body *'))].filter(vis)
    if (m.text) {
      found = found.filter(el => [el.getAttribute('aria-label'), el.innerText, el.getAttribute('placeholder'), el.value].some(t => norm(t) === m.text))
      found = found.filter(el => !found.some(o => o !== el && el.contains(o)))
      const controls = found.filter(el => el.matches(control))
      if (controls.length) found = controls
    }
    let el = found[m.nth || 0]
    if (!el) return { missing: JSON.stringify(m.css || '') + ' ' + JSON.stringify(m.text || '') + ' (' + found.length + ' found)' }
    for (let i = 0; i < (m.up || 0); i++) el = el.parentElement
    if (m.closest) el = el.closest(m.closest)
    const r = el.getBoundingClientRect()
    return { x: r.left, y: r.top, w: r.width, h: r.height }
  })`

/** Sets the theme the way the app stores it, and reloads on the Prompts page. */

/** Renders the annotated copy: the screenshot with a ring and number on each control, and a key beside it. */
export function annotate(png, boxes, shot, mode, file) {
  const [w, h] = shot.size, pad = 40, key = 400, dark = mode === 'dark'
  // The key can be taller than a small window such as the Deck: render on a tall page, then trim the empty rows.
  const W = pad + w + pad + key + pad, H = Math.max(pad + h + pad, 1400)
  const accent = '#ff5a1f'
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const placed = []
  const rings = boxes.map((b, i) => {
    // The ring stands clear of the control and its number sits outside the ring's corner, so neither covers
    // text; both may reach into the margin around the window. A number that would land on an earlier one
    // moves right along the top of its ring.
    const g = 5, lo = 4 - pad, x = Math.max(b.x - g, lo), y = Math.max(b.y - g, lo)
    const bw = Math.min(b.x + b.w + g, w + pad - 4) - x, bh = Math.min(b.y + b.h + g, h + pad - 4) - y
    // In dense text, such as a terminal's, a box may ask for its number beside it instead, where the line has room.
    const side = { left: [x - 16, y + bh / 2], right: [x + bw + 16, y + bh / 2] }[b.side] ?? [x - 6, y - 6]
    let cx = Math.min(Math.max(side[0], 14 - pad), w + pad - 14)
    const cy = Math.min(Math.max(side[1], 14 - pad), h + pad - 14)
    while (!b.side && placed.some(([px, py]) => Math.hypot(px - cx, py - cy) < 30) && cx + 30 < x + bw) cx += 30
    placed.push([cx, cy])
    return `<div class="ring" style="left:${x}px;top:${y}px;width:${bw}px;height:${bh}px"></div><div class="dot" style="left:${cx - 13}px;top:${cy - 13}px">${i + 1}</div>`
  }).join('')
  const notes = shot.notes.map((n, i) => `<li><span class="dot static">${i + 1}</span><div><b>${esc(n.title)}</b><p>${esc(n.text)}</p></div></li>`).join('')
  const html = `<!doctype html><meta charset="utf-8"><style>
    *{box-sizing:border-box;margin:0}
    body{width:${W}px;height:${H}px;background:${dark ? '#0b0d12' : '#eef0f5'};font:15px/1.45 Inter,system-ui,sans-serif;color:${dark ? '#e6e8ee' : '#1b1e27'};overflow:hidden}
    .shot{position:absolute;left:${pad}px;top:${pad}px;width:${w}px;height:${h}px;border-radius:12px;overflow:hidden;box-shadow:0 18px 50px rgba(0,0,0,${dark ? '.55' : '.18'}),0 0 0 1px rgba(${dark ? '255,255,255,.08' : '0,0,0,.08'})}
    .shot img{display:block;width:${w}px;height:${h}px}
    .marks{position:absolute;left:${pad}px;top:${pad}px;width:${w}px;height:${h}px}
    .ring{position:absolute;border:3px solid ${accent};border-radius:8px;box-shadow:0 0 0 3px rgba(255,90,31,.25)}
    .dot{position:absolute;width:26px;height:26px;border-radius:50%;background:${accent};color:#fff;font-weight:700;font-size:14px;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,.35)}
    .dot.static{position:static;flex:none;margin-top:1px}
    aside{position:absolute;left:${pad + w + pad}px;top:${pad}px;width:${key}px}
    h1{font-size:24px;line-height:1.2;margin-bottom:6px}
    .sub{color:${dark ? '#9aa1b2' : '#5b6172'};margin-bottom:22px}
    ul{list-style:none;padding:0;display:flex;flex-direction:column;gap:16px}
    li{display:flex;gap:12px}
    li p{color:${dark ? '#b9bfcc' : '#444a5a'};margin-top:2px}
  </style><body><div class="shot"><img src="data:image/png;base64,${png.toString('base64')}"></div><div class="marks">${rings}</div>
  <aside><h1>${esc(shot.title)}</h1><p class="sub">${esc(shot.subtitle)}</p><ul>${notes}</ul></aside></body>`
  const page = '/tmp/shots-annotate.html'
  rmSync(file, { force: true })
  writeFileSync(page, html)
  const r = spawnSync('e2e-chromium', ['--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--hide-scrollbars', '--force-device-scale-factor=2',
    '--user-data-dir=/tmp/shots-chromium', `--window-size=${W},${H}`, `--screenshot=${file}`, `file://${page}`],
    // Without the test session's display and bus: Chromium waited on the session bus and never returned.
    { encoding: 'utf8', timeout: 120000, env: { PATH: process.env.PATH, HOME: '/tmp' } })
  // Chromium exits 0 even when its renderer fails (Docker's small /dev/shm did that), so check the file.
  assert.ok(r.status === 0 && existsSync(file), `annotating ${file}: ${r.error ?? r.stderr.slice(-800)}`)
  trim(file, pad * 2)
}

/** Cuts the rows below the last one that differs from the background, keeping `margin` rows. */
function trim(file, margin) {
  const { width, height, rgba } = decode(readFileSync(file))
  const bg = rgba.subarray(0, 4), row = width * 4
  const plain = y => { for (let i = y * row; i < (y + 1) * row; i += 4) if (Math.abs(rgba[i] - bg[0]) + Math.abs(rgba[i + 1] - bg[1]) + Math.abs(rgba[i + 2] - bg[2]) > 6) return false; return true }
  let last = height - 1
  while (last > 0 && plain(last)) last--
  const keep = Math.min(height, last + 1 + margin)
  writeFileSync(file, encode({ width, height: keep, rgba: rgba.subarray(0, keep * row) }))
}
