import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

// The allowlist limits which built-in Tauri APIs a script in the app window can call. It must open
// exactly what the interface imports, so injected script cannot reach the shell, files or network.
// PromptPro's own commands (invoke) and events are not governed by the allowlist.

const conf = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'))
const cargo = readFileSync('src-tauri/Cargo.toml', 'utf8')

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(p) && !/(\.test\.|__tests__|\/test\/)/.test(p) ? [p] : []
  })
}

// Built-in APIs the interface imports, as { module: [functions] }.
const used: Record<string, Set<string>> = {}
for (const f of walk('src')) {
  for (const m of readFileSync(f, 'utf8').matchAll(/import\s*\{([^}]*)\}\s*from\s*'@tauri-apps\/api\/([a-z-]+)'/g)) {
    const names = m[1].split(',').map(s => s.trim().split(/\s+as\s+/)[0]).filter(Boolean)
    used[m[2]] = new Set([...(used[m[2]] ?? []), ...names])
  }
}
// Tauri 1 replaces window.confirm and window.alert with native dialogs, which need the dialog API, and moves
// a window when an element marked data-tauri-drag-region is dragged, which needs window.startDragging.
const IMPLICIT: Record<string, [string, string]> = {
  'window.confirm(': ['dialog', 'confirm'],
  'window.alert(': ['dialog', 'message'],
  'data-tauri-drag-region': ['window', 'startDragging'],
}
for (const f of walk('src')) {
  const text = readFileSync(f, 'utf8')
  for (const [call, [mod, fn]] of Object.entries(IMPLICIT)) if (text.includes(call)) used[mod] = new Set([...(used[mod] ?? []), fn])
}
// Cargo features are kebab-case: window.startDragging is window-start-dragging.
const kebab = (fn: string) => fn.replace(/[A-Z]/g, c => '-' + c.toLowerCase())
// Always available whatever the allowlist says: commands and events.
const CORE = ['tauri', 'event']

describe('Tauri allowlist (src-tauri/tauri.conf.json)', () => {
  it('opens nothing by default', () => {
    expect(conf.tauri.allowlist.all).toBe(false)
    expect(cargo).not.toMatch(/"api-all"|"[a-z-]+-all"/)
  })

  it('opens exactly the built-in APIs the interface imports', () => {
    const opened = Object.entries(conf.tauri.allowlist as Record<string, unknown>)
      .filter(([k]) => k !== 'all')
      .flatMap(([mod, v]) => Object.entries(v as Record<string, boolean>).filter(([fn, on]) => fn !== 'all' && on).map(([fn]) => `${mod}.${fn}`))
      .sort()
    const imported = Object.entries(used).filter(([mod]) => !CORE.includes(mod))
      .flatMap(([mod, fns]) => [...fns].map(fn => `${mod}.${fn}`)).sort()
    expect(opened).toEqual(imported)
  })

  it('enables the matching cargo feature for each opened API, and nothing broader', () => {
    const features = cargo.match(/^tauri = \{[^}]*features = \[([^\]]*)\]/m)![1].match(/"([a-z-]+)"/g)!.map(s => s.slice(1, -1))
    for (const [mod, fns] of Object.entries(used)) if (!CORE.includes(mod)) for (const fn of fns) expect(features).toContain(`${mod}-${kebab(fn)}`)
    // Rust-only features, not exposed to the window: the Deck's global shortcut, the capture notification, and
    // clipboard (without it the Deck's Alt+Enter copy is lost on Linux once the Deck hides; W-51 fails).
    expect(features.filter(f => !f.includes('-') || !Object.keys(used).some(m => f.startsWith(m + '-'))).sort())
      .toEqual(['clipboard', 'global-shortcut', 'notification', 'system-tray'])
  })
})
