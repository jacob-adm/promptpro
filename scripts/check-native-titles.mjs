#!/usr/bin/env node
// Fails when a native title= tooltip is added to src/. Use the Tooltip component instead: native
// titles never show on keyboard focus and screen readers announce them unreliably. The baseline holds
// the titles not yet converted; lower a file's number when you convert it, never raise it.
// Usage: node scripts/check-native-titles.mjs [--print] [--root <dir>]   (--print shows the current counts as JSON)
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const at = process.argv.indexOf('--root')
const root = at > 0 ? process.argv[at + 1] : new URL('..', import.meta.url).pathname
const baseline = JSON.parse(readFileSync(join(root, 'scripts/native-titles-baseline.json'), 'utf8'))

function files(dir) {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) return name === '__tests__' ? [] : files(p)
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [p] : []
  })
}

// A title= belongs to the nearest tag opened before it; only lowercase (DOM) tags count.
function countNativeTitles(source) {
  let n = 0
  for (const m of source.matchAll(/\stitle=/g)) {
    const before = source.slice(0, m.index)
    const tag = before.slice(before.lastIndexOf('<') + 1).match(/^([A-Za-z][\w.]*)/)
    if (tag && /^[a-z]/.test(tag[1])) n++
  }
  return n
}

const counts = {}
for (const f of files(join(root, 'src'))) {
  const n = countNativeTitles(readFileSync(f, 'utf8'))
  if (n) counts[relative(root, f)] = n
}

if (process.argv.includes('--print')) {
  console.log(JSON.stringify(counts, null, 2))
  process.exit(0)
}

let failed = false
for (const [f, n] of Object.entries(counts)) {
  const allowed = baseline[f] ?? 0
  if (n > allowed) {
    console.error(`${f}: ${n} native title= (allowed ${allowed}). Use <Tooltip> from src/components/Tooltip.tsx.`)
    failed = true
  }
}
process.exit(failed ? 1 : 0)
