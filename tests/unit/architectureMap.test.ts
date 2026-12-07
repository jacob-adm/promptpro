import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'

// docs/architecture/ must describe the code as it is. This test recomputes each table from the
// source, so a command, caller, extension action or helper request cannot drift out of the docs.

const read = (p: string) => readFileSync(p, 'utf8')

function walk(dir: string, keep: (p: string) => boolean): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? walk(path, keep) : keep(path) ? [path] : []
  })
}

/** Rows of every markdown table in `md` whose first cell is code, as arrays of raw cells. */
function tableRows(md: string): string[][] {
  return md
    .split('\n')
    .filter(l => l.startsWith('| `'))
    .map(l => l.split('|').slice(1, -1).map(c => c.trim()))
}

describe('backend command map (docs/architecture/commands.md)', () => {
  const main = read('src-tauri/src/main.rs')
  const handler = main.match(/generate_handler!\[([\s\S]*?)\]/)![1]
  const registered = handler.split(',').map(s => s.trim()).filter(Boolean).map(s => s.split('::').pop()!)

  // Interface source the app actually loads: files reached through imports from src/main.tsx.
  const sources = walk('src', p => /\.tsx?$/.test(p) && !/(\.test\.|__tests__|\/test\/)/.test(p))
  const text = new Map(sources.map(f => [f, read(f)]))
  const loaded = new Set<string>()
  const visit = (f: string) => {
    if (loaded.has(f)) return
    loaded.add(f)
    for (const m of text.get(f)!.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
      const base = normalize(join(dirname(f), m[1]))
      const hit = [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`, base].find(c => text.has(c))
      if (hit) visit(hit)
    }
  }
  visit('src/main.tsx')

  const callersOf = (cmd: string) =>
    sources.filter(f => loaded.has(f) && new RegExp(`['"\`]${cmd}['"\`]`).test(text.get(f)!)).sort()

  const rows = tableRows(read('docs/architecture/commands.md'))
  const documented = rows.map(r => r[0].replace(/`/g, ''))

  it('lists exactly the registered commands', () => {
    expect([...documented].sort()).toEqual([...registered].sort())
  })

  it('names the right module and the loaded callers for each command', () => {
    for (const [cmdCell, defCell, callCell] of rows) {
      const cmd = cmdCell.replace(/`/g, '')
      const file = defCell.replace(/`/g, '')
      expect(new RegExp(`fn\\s+${cmd}\\s*[<(]`).test(read(file)), `${cmd} defined in ${file}`).toBe(true)
      const callers = callersOf(cmd)
      if (callers.length === 0) expect(callCell.startsWith('**none**'), `${cmd} has no loaded caller`).toBe(true)
      else expect(callCell, cmd).toBe(callers.map(c => `\`${c}\``).join(', '))
    }
  })

  it('states the uncalled count that the table shows', () => {
    const none = rows.filter(r => r[2].startsWith('**none**')).length
    expect(read('docs/architecture/commands.md')).toContain(`${registered.length} commands are registered. ${none} of them`)
  })
})

describe('extension and helper map (docs/architecture/extension.md)', () => {
  const md = read('docs/architecture/extension.md')
  const background = read('chrome-extension/background.js')
  const host = read('src-tauri/src/bin/promptpro_host.rs')
  const [actionPart, requestPart] = md.split('## Helper requests')

  it('lists exactly the actions the background worker handles, with the helper request each sends', () => {
    const handled = [...background.matchAll(/case\s+'([A-Z_]+)'/g)].map(m => m[1])
    const rows = tableRows(actionPart)
    const documented = rows.flatMap(r => [...r[0].matchAll(/`([A-Z_]+)`/g)].map(m => m[1]))
    expect([...documented].sort()).toEqual([...new Set(handled)].sort())
    for (const r of rows) {
      const actions = [...r[0].matchAll(/`([A-Z_]+)`/g)].map(m => m[1])
      for (const a of actions) {
        const start = background.indexOf(`case '${a}'`)
        const next = background.slice(start + 1).search(/case\s+'[A-Z_]+'/)
        const block = background.slice(start, next < 0 ? undefined : start + 1 + next)
        const sent = [...block.matchAll(/type:\s*'([a-z_]+)'/g)].map(m => m[1])
        expect(r[1].replace(/`/g, ''), a).toBe([...new Set(sent)].join(', '))
      }
    }
  })

  it('lists exactly the requests the helper handles, and which ones the extension sends', () => {
    const handled = [...host.matchAll(/#\[serde\(rename = "([a-z_]+)"\)\]/g)].map(m => m[1])
    const sent = new Set([...background.matchAll(/type:\s*'([a-z_]+)'/g)].map(m => m[1]))
    const rows = tableRows(requestPart)
    expect(rows.map(r => r[0].replace(/`/g, '')).sort()).toEqual([...handled].sort())
    for (const [req, yes] of rows) expect(yes, req).toBe(sent.has(req.replace(/`/g, '')) ? 'yes' : 'no')
  })
})

describe('visual baselines (docs/architecture/visual.md)', () => {
  it('lists exactly the baseline images in tests/e2e-app/visual', () => {
    const files = readdirSync('tests/e2e-app/visual').filter(f => f.endsWith('.png')).map(f => f.slice(0, -4)).sort()
    const documented = tableRows(read('docs/architecture/visual.md'))
      .flatMap(([surface, captures]) => captures.split(',').map(c => `${surface.replace(/`/g, '')}--${c.trim()}`))
      .sort()
    expect(documented).toEqual(files)
    expect(read('docs/architecture/visual.md')).toContain(`${files.length} screens.`)
  })
})

describe('visual audit (docs/architecture/audit.md)', () => {
  it('cites only screens that have a baseline image', () => {
    const md = read('docs/architecture/audit.md')
    const files = new Set(readdirSync('tests/e2e-app/visual').map(f => f.replace(/\.png$/, '')))
    const cited = [...md.matchAll(/`((?:page|phone|editor|palette|deck)[a-z0-9-]*--[a-z-]+)`/g)].map(m => m[1])
    expect(cited.length).toBeGreaterThan(0)
    expect(cited.filter(c => !files.has(c))).toEqual([])
    for (const m of md.matchAll(/\(\.\.\/\.\.\/(tests\/e2e-app\/visual\/[^)]+\.png)\)/g)) expect(readdirSync('tests/e2e-app/visual')).toContain(m[1].split('/').pop())
  })
})

describe('claims ledger (docs/architecture/claims.md)', () => {
  const md = read('docs/architecture/claims.md')
  const status = new Map([...read('docs/workflows.md').matchAll(/^\| (W-\d+) \|[^|]+\|[^|]+\| (\w+) \|/gm)].map(m => [m[1], m[2]]))
  const RATINGS = ['Verified', 'Partial', 'Unproven', 'False']
  // Claim rows: every table row under a "## " heading whose second-to-last cell is a rating.
  const sections = md.split('\n## ').slice(1).map(s => {
    const [title, ...lines] = s.split('\n')
    const rows = lines.filter(l => l.startsWith('| ') && !l.startsWith('| ---'))
      .map(l => l.split('|').slice(1, -1).map(c => c.trim()))
      .filter(r => r.length === 3 && RATINGS.includes(r[1]))
    return { title, rows }
  })
  const claims = sections.flatMap(s => s.rows)
  const source = walk('src', p => /\.tsx?$/.test(p)).concat(walk('src-tauri/src', p => p.endsWith('.rs')), walk('chrome-extension', p => p.endsWith('.js')))
    .map(read).join('\n')

  it('rates every claim and cites only workflows that exist', () => {
    expect(claims.length).toBeGreaterThan(30)
    for (const [claim, rating, evidence] of claims) {
      const ids = evidence.match(/W-\d+/g) ?? []
      for (const id of ids) expect(status.has(id), `${id} in "${claim}"`).toBe(true)
      if (rating === 'Verified') for (const id of ids) expect(status.get(id), `${id} cited as proof of "${claim}"`).toBe('verified')
    }
  })

  it('cites only files and functions that exist', () => {
    for (const [claim, , evidence] of claims) {
      for (const [, code] of evidence.matchAll(/`([^`]+)`/g)) {
        if (/^[\w./-]+\.\w+$/.test(code) && code.includes('/')) expect(statSync(code).isFile(), `${code} in "${claim}"`).toBe(true)
        else if (/^[a-z][a-z0-9]*(_[a-z0-9]+){2,}$/.test(code)) expect(source.includes(code), `${code} in "${claim}"`).toBe(true)
      }
    }
  })

  it('totals match the rows', () => {
    const totals = new Map(md.split('## Totals')[1].split('\n').filter(l => l.startsWith('| ') && !l.startsWith('| ---') && !l.startsWith('| Source'))
      .map(l => l.split('|').slice(1, -1).map(c => c.replace(/\*/g, '').trim())).map(([name, ...n]) => [name, n.map(Number)]))
    const count = (rows: string[][]) => RATINGS.map(r => rows.filter(row => row[1] === r).length)
    for (const s of sections.filter(s => s.rows.length)) {
      const name = s.title.replace("The app's own screens", 'App screens')
      expect(totals.get(name), s.title).toEqual(count(s.rows))
    }
    expect(totals.get('All')).toEqual(count(claims))
  })
})

describe('exhibit (docs/architecture/exhibit.md)', () => {
  const md = read('docs/architecture/exhibit.md')
  const workflows = new Map([...read('docs/workflows.md').matchAll(/^\| (W-\d+) \|[^|]+\|[^|]+\| (\w+) \|/gm)].map(m => [m[1], m[2]]))
  const ids = (s: string) => s.match(/W-\d+/g) ?? []
  const baselines = readdirSync('tests/e2e-app/visual').filter(f => f.endsWith('.png')).map(f => f.slice(0, -4))
  const surfaceOf = (screen: string) => screen.split('--')[0]
  const surfaces = new Set(baselines.map(surfaceOf))

  // Audit findings per surface: screens cited in the finding's section, plus, for the two measured
  // findings, every screen where the measurement found something.
  const audit = read('docs/architecture/audit.md')
  const measured = JSON.parse(read('docs/architecture/audit-measurements.json'))
  const findingSurfaces = new Map(audit.split('\n### ').slice(1).map(s => {
    const cited = [...s.matchAll(/`((?:page|phone|editor|palette|deck)[a-z0-9-]*--[a-z-]+)`/g)].map(m => surfaceOf(m[1]))
    return [s.slice(0, 4), new Set(cited)] as [string, Set<string>]
  }))
  for (const c of measured.contrast) if (c.theme === 'light') for (const s of c.screens) findingSurfaces.get('A-02')!.add(surfaceOf(s))
  for (const k of ['unnamed', 'placeholder', 'small']) for (const list of Object.values(measured[k]) as string[][]) for (const s of list) findingSurfaces.get('A-04')!.add(surfaceOf(s))

  const screens = md.split('## The screens')[1].split('\n### ')[0]
  const gallery = tableRows(screens)

  it('states figures that match their sources', () => {
    const status = [...workflows.values()]
    const verified = status.filter(s => s === 'verified').length
    const manual = status.filter(s => s === 'manual').length
    expect(md).toContain(`| ${workflows.size}: ${verified} verified by an end-to-end test, ${manual} checked by hand |`)

    const cmds = read('docs/architecture/commands.md').match(/(\d+) commands are registered\. (\d+) of them/)!
    expect(md).toContain(`| ${cmds[1]} registered, ${cmds[2]} with no caller in the loaded interface |`)

    const actions = new Set([...read('chrome-extension/background.js').matchAll(/case\s+'([A-Z_]+)'/g)].map(m => m[1])).size
    const requests = [...read('src-tauri/src/bin/promptpro_host.rs').matchAll(/#\[serde\(rename = "([a-z_]+)"\)\]/g)].length
    expect(md).toContain(`| ${actions} actions in the background worker, ${requests} requests the helper answers |`)
    const driven = read('docs/architecture/extension.md').match(/^\| `[A-Z_]+` \|[^\n]*\| Verified by W-/gm)?.length
    expect(md).toContain(`${driven === actions ? 'All ' : 'Only '}${driven} of the extension's ${actions} actions`)

    expect(md).toContain(`| Screens under pixel comparison | ${baselines.length} |`)

    const severities = audit.split('## Summary')[1].split('\n## ')[0].split('\n').filter(l => /^\| A-\d+/.test(l)).map(l => l.split('|')[3].trim())
    const n = (p: RegExp) => severities.filter(s => p.test(s)).length
    expect(md).toContain(`| ${severities.length}: ${n(/^High/)} High, ${n(/^Medium/)} Medium, ${n(/^Low/)} Low, ${n(/^(Design note|Info)/)} notes |`)

    const all = read('docs/architecture/claims.md').match(/\| \*\*All\*\* \| \*\*(\d+)\*\* \| \*\*(\d+)\*\* \| \*\*(\d+)\*\* \| \*\*(\d+)\*\* \|/)!.slice(1).map(Number)
    const sum = all.reduce((a, b) => a + b, 0)
    expect(md).toContain(`| ${sum}: ${all[0]} verified, ${all[1]} partial, ${all[2]} unproven, ${all[3]} false |`)
    expect(md).toContain(`Of the ${sum} claims, ${all[2]} are unproven and ${all[3]} false`)
    expect(read('docs/architecture/README.md')).toContain(`(claims.md): ${all[0]} verified, ${all[1]} partial, ${all[2]} unproven, ${all[3]} false.`)
  })

  it('shows every captured surface once, with a real capture of it', () => {
    const listed = gallery.flatMap(r => [...r[0].matchAll(/`([a-z0-9-]+)`/g)].map(m => m[1]))
    expect([...listed].sort()).toEqual([...surfaces].sort())
    for (const r of gallery) {
      const src = r[1].match(/src="\.\.\/\.\.\/tests\/e2e-app\/visual\/([^"]+)\.png"/)![1]
      expect(baselines, src).toContain(src)
      expect(r[0], src).toContain(`\`${surfaceOf(src)}\``)
    }
  })

  it('lists the audit findings of each surface, and those of none', () => {
    for (const r of gallery) {
      const own = [...r[0].matchAll(/`([a-z0-9-]+)`/g)].map(m => m[1])
      const expected = [...findingSurfaces].filter(([, s]) => own.some(o => s.has(o))).map(([id]) => id).sort()
      expect(r[3], r[0]).toBe(expected.join(', ') || 'none')
    }
    const none = [...findingSurfaces].filter(([, s]) => s.size === 0).map(([id]) => id)
    const stated = md.split('### Findings not tied to one screen')[1].split('\n## ')[0].match(/A-\d+/g)
    expect(stated).toEqual(none)
  })

  it('places every workflow exactly once and marks the manual ones', () => {
    const elsewhere = md.split('### Workflows with no captured screen')[1].split('\n### ')[0]
    const cells = gallery.map(r => r[2]).concat(elsewhere.split('\n').filter(l => /^\| W-/.test(l)).map(l => l.split('|')[1]))
    const placed = cells.flatMap(ids)
    expect([...placed].sort()).toEqual([...workflows.keys()].sort())
    for (const cell of cells) for (const m of cell.matchAll(/(W-\d+)( \(manual\))?/g)) expect(!!m[2], m[1]).toBe(workflows.get(m[1]) === 'manual')
    const manual = [...workflows].filter(([, s]) => s === 'manual').map(([id]) => id)
    expect(md).toContain(`- Checked by hand only: ${manual.length} workflows, ${manual.slice(0, -1).join(', ')} and ${manual.at(-1)}.`)
  })

  it('labels each connection with a workflow its end-to-end test verifies', () => {
    const diagram = md.split('```mermaid')[1].split('```')[0]
    const cited = ids(diagram)
    expect(cited.length).toBeGreaterThan(5)
    for (const id of cited) expect(workflows.get(id), id).toBe('verified')
    for (const id of ids(md.split('Not drawn:')[1].split('\n')[0])) expect(workflows.get(id), id).toBe('manual')
  })
})
