// Merges the per-screen audits that visual.e2e.mjs writes (<name>.audit.json, next to each capture)
// into one file: each finding once, with the screens it was measured on.
//   node tests/e2e-app/merge-audit.mjs $E2E_ARTIFACTS/visual > docs/architecture/audit-measurements.json
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.argv[2]
if (!dir) { console.error('usage: merge-audit.mjs <dir with *.audit.json>'); process.exit(2) }

const screens = readdirSync(dir).filter(f => f.endsWith('.audit.json')).sort()
const byLabel = () => new Map()
const unnamed = byLabel(), placeholder = byLabel(), small = byLabel(), contrast = new Map()
const add = (map, key, screen) => map.set(key, [...(map.get(key) ?? []), screen])

for (const file of screens) {
  const screen = file.slice(0, -'.audit.json'.length)
  const theme = screen.endsWith('--light') ? 'light' : 'dark'
  const a = JSON.parse(readFileSync(join(dir, file), 'utf8'))
  for (const u of new Set(a.unnamed)) add(unnamed, u, screen)
  for (const p of new Set(a.placeholderOnly)) add(placeholder, p, screen)
  for (const s of new Set(a.smallTargets)) add(small, s, screen)
  for (const c of a.contrast) {
    const key = [theme, c.text, c.el, c.fg, c.bg].join('|')
    const seen = contrast.get(key)
    if (seen) { if (!seen.screens.includes(screen)) seen.screens.push(screen); seen.ratio = Math.min(seen.ratio, c.ratio) }
    else contrast.set(key, { text: c.text, ratio: c.ratio, need: c.need, el: c.el, fg: c.fg, bg: c.bg, theme, screens: [screen] })
  }
}

const sorted = map => Object.fromEntries([...map].sort(([a], [b]) => a.localeCompare(b)))
console.log(JSON.stringify({
  unnamed: sorted(unnamed),
  placeholder: sorted(placeholder),
  contrast: [...contrast.values()].sort((a, b) => a.ratio - b.ratio || a.text.localeCompare(b.text)),
  small: sorted(small),
}, null, 2))
