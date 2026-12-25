import { describe, expect, it } from 'vitest'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

// The manual (docs/manual) may describe only workflows that a real-app test
// verifies, and must describe all of them. Its pages form one linked set.
const dir = 'docs/manual'
const files = readdirSync(dir).filter(f => f.endsWith('.md'))
const pages = files.filter(f => f !== 'README.md')
const text = (f: string) => readFileSync(join(dir, f), 'utf8')
const links = (s: string) => [...s.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)].map(m => m[1]).filter(l => !/^[a-z]+:/.test(l))

const status = new Map(
  readFileSync('docs/workflows.md', 'utf8')
    .split('\n')
    .map(l => l.match(/^\| (W-\d+) \|[^|]+\|[^|]+\| (\w+) \|/))
    .filter((m): m is RegExpMatchArray => !!m)
    .map(([, id, s]) => [id, s] as const),
)
const cited = new Set(files.flatMap(f => text(f).match(/W-\d+/g) ?? []))

describe('user manual', () => {
  it('cites only verified workflows', () => {
    expect([...cited].filter(id => status.get(id) !== 'verified')).toEqual([])
  })

  it('cites every verified workflow', () => {
    expect([...status].filter(([id, s]) => s === 'verified' && !cited.has(id)).map(([id]) => id)).toEqual([])
  })

  it('has a home page that links every page', () => {
    expect(pages.length).toBeGreaterThan(5)
    expect(pages.filter(p => !links(text('README.md')).includes(p))).toEqual([])
  })

  it('gives every page a way home and to its neighbours', () => {
    const order = links(text('README.md').split('## ')[0]).filter(l => pages.includes(l))
    for (const [i, p] of order.entries()) {
      const nav = text(p).trimEnd().split('\n').pop()!
      const want = [order[i - 1], 'README.md', order[i + 1]].filter(Boolean)
      expect(links(nav), p).toEqual(want)
    }
  })

  it('explains every code that the app offers to insert or copy', () => {
    const editor = readFileSync('src/components/PromptEditor.tsx', 'utf8')
    const palette = readFileSync('src/components/CommandDeckOmnibar.tsx', 'utf8')
    const offered = [
      ...[...editor.matchAll(/handleInsertToken\('([^']+)'\)/g)].map(m => m[1]),
      ...[...palette.matchAll(/name: '([[{][^']+)'/g)].map(m => m[1]),
    ].flatMap(t => [...t.matchAll(/\[([A-Z]+)|\{\{(\w+)/g)].map(m => m[1] ?? m[2])).filter(t => t !== 'variable')
    expect(offered.length).toBeGreaterThan(20)
    const page = text('codes.md')
    expect(offered.filter(t => !new RegExp(`[[{]${t}\\b`).test(page))).toEqual([])
  })

  it('holds no relative link that goes nowhere', () => {
    const all = ['README.md', 'SECURITY.md', 'CONTRIBUTING.md', ...files.map(f => join(dir, f))]
    const dead = all.flatMap(f => links(readFileSync(f, 'utf8')).filter(l => !existsSync(join(dirname(f), l))).map(l => `${f}: ${l}`))
    expect(dead).toEqual([])
  })
})
