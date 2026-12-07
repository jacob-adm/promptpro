import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

// The release checklist must hold every workflow the gates cannot check, and cite only real ones.
const checklist = readFileSync('docs/RELEASE_CHECKLIST.md', 'utf8')
const rows = readFileSync('docs/workflows.md', 'utf8').split('\n').filter(l => /^\| W-\d+ \|/.test(l))
const status = new Map(rows.map(l => { const c = l.split('|').map(x => x.trim()); return [c[1], c[4]] }))

describe('release checklist (docs/RELEASE_CHECKLIST.md)', () => {
  it('lists every workflow that is checked by hand', () => {
    const manual = [...status].filter(([, s]) => s === 'manual').map(([id]) => id)
    expect(manual.length).toBeGreaterThan(0)
    expect(manual.filter(id => !checklist.includes(`(${id})`))).toEqual([])
  })

  it('cites only workflows that exist', () => {
    const cited = [...new Set(checklist.match(/W-\d+/g) ?? [])]
    expect(cited.filter(id => !status.has(id))).toEqual([])
  })
})
