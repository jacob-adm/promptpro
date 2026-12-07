import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// docs/workflows.md is the list of everything a person can do with PromptPro. A row
// marked "verified" must have a real-app test with its ID, and every test ID a row.
const rows = readFileSync('docs/workflows.md', 'utf8')
  .split('\n')
  .map(l => l.match(/^\| (W-\d+) \|[^|]+\|[^|]+\| (\w+) \| ([^|]*)\|/))
  .filter((m): m is RegExpMatchArray => !!m)
  .map(([, id, status, evidence]) => ({ id, status, evidence: evidence.trim() }))

// The Linux real-app tests (ci/e2e/run.sh) and the macOS ones (ci/macos/run.sh).
const suites = [['tests/e2e-app', '.e2e.mjs'], ['tests/macos', '.macos.mjs']]
const tests = suites.flatMap(([dir, ext]) => readdirSync(dir)
  .filter(f => f.endsWith(ext))
  .flatMap(f => [...readFileSync(join(dir, f), 'utf8').matchAll(/test\('(W-\d+) /g)].map(m => ({ id: m[1], file: `${dir}/${f}` }))))

describe('workflow inventory', () => {
  it('lists workflows with unique IDs and known statuses', () => {
    expect(rows.length).toBeGreaterThan(0)
    expect(new Set(rows.map(r => r.id)).size).toBe(rows.length)
    expect(rows.filter(r => !['verified', 'manual', 'untested'].includes(r.status))).toEqual([])
  })

  it('backs every verified workflow with a real-app test in the named file', () => {
    const missing = rows
      .filter(r => r.status === 'verified')
      .filter(r => !tests.some(t => t.id === r.id && t.file === r.evidence))
    expect(missing).toEqual([])
  })

  it('lists every real-app test as a verified workflow', () => {
    const unlisted = tests.filter(t => !rows.some(r => r.id === t.id && r.status === 'verified'))
    expect(unlisted).toEqual([])
  })

  it('gives a reason for every manual workflow', () => {
    expect(rows.filter(r => r.status === 'manual' && !r.evidence)).toEqual([])
  })
})
