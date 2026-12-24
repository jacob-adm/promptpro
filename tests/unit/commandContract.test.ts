/**
 * Frontend ↔ backend command contract.
 *
 * Reads the real sources: every `invoke('<cmd>', { ... })` in the frontend is checked against
 * the commands registered in `src-tauri/src/main.rs`. Frontend tests mock `invoke`, so without
 * this test a renamed command or a wrong argument shape fails only at runtime.
 *
 * Tauri converts top-level argument names to snake_case, but not the fields inside an `input`
 * struct; those structs use `#[serde(rename_all = "camelCase", deny_unknown_fields)]`.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(__dirname, '..', '..')
const MAIN_RS = readFileSync(join(ROOT, 'src-tauri/src/main.rs'), 'utf8')
/** Command sources: main.rs plus modules whose commands it registers as `module::name`. */
const COMMAND_RS = [...MAIN_RS.matchAll(/^mod (\w+);/gm)]
  .map(m => join(ROOT, 'src-tauri/src', `${m[1]}.rs`))
  .reduce((all, file) => all + readFileSync(file, 'utf8'), MAIN_RS)

/** Known gaps. Remove an entry when its gap is closed. */
const KNOWN_GAPS: Record<string, string> = {
  get_shared_libraries: 'sharing has no transport',
  'add_variant_to_experiment.args': 'variant text vs prompt version id',
  'update_prompt.input.tags': 'tags not stored',
}

const camel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())

function registeredCommands(): Set<string> {
  const block = MAIN_RS.match(/generate_handler!\[([\s\S]*?)\]/)
  if (!block) throw new Error('generate_handler! not found')
  return new Set(block[1].split(',').map(s => s.trim().split('::').pop()!).filter(Boolean))
}

/** Command name → top-level parameter names (camelCase) and the input struct, if any. */
function commandSignatures() {
  const sigs = new Map<string, { params: string[]; inputStruct?: string }>()
  const re = /#\[tauri::command\]\s*(?:pub\s+)?(?:async\s+)?fn\s+(\w+)\s*\(([^)]*)\)\s*(?:->|\{)/g
  for (const m of COMMAND_RS.matchAll(re)) {
    const params: string[] = []
    let inputStruct: string | undefined
    for (const raw of m[2].split(',')) {
      const colon = raw.indexOf(':')
      const name = raw.slice(0, colon).trim()
      const type = raw.slice(colon + 1).trim()
      if (colon === -1) continue
      if (!name || !type || /AppHandle|State</.test(type)) continue
      params.push(camel(name))
      if (name === 'input') inputStruct = type
    }
    sigs.set(m[1], { params, inputStruct })
  }
  return sigs
}

function structFields(name: string): string[] {
  const m = COMMAND_RS.match(new RegExp(`struct ${name}\\s*\\{([\\s\\S]*?)\\}`))
  if (!m) throw new Error(`struct ${name} not found`)
  return m[1].split(',').map(f => f.trim().split(':')[0]?.replace(/^pub\s+/, '')).filter(Boolean).map(camel)
}

/** Top-level keys of an object literal starting at `src[start] === '{'`. */
function objectKeys(src: string, start: number): { keys: Map<string, string>; end: number } {
  const keys = new Map<string, string>()
  let depth = 0
  let segStart = start + 1
  const flush = (end: number) => {
    const seg = src.slice(segStart, end).trim()
    if (!seg) return
    const colon = seg.search(/:(?!:)/)
    const key = (colon === -1 ? seg : seg.slice(0, colon)).trim().replace(/^['"]|['"]$/g, '')
    keys.set(key, colon === -1 ? key : seg.slice(colon + 1).trim())
  }
  for (let i = start; i < src.length; i++) {
    const c = src[i]
    if (c === '{' || c === '(' || c === '[') depth++
    else if (c === '}' || c === ')' || c === ']') {
      depth--
      if (depth === 0) { flush(i); return { keys, end: i } }
    } else if (c === ',' && depth === 1) { flush(i); segStart = i + 1 }
  }
  throw new Error('unterminated object literal')
}

interface Call { file: string; cmd: string; args?: Map<string, string> }

function frontendCalls(): Call[] {
  const files: string[] = []
  const walk = (dir: string) => {
    for (const e of readdirSync(dir)) {
      const p = join(dir, e)
      if (statSync(p).isDirectory()) { if (e !== '__tests__' && e !== 'test') walk(p) }
      else if (/\.(tsx?|html)$/.test(e)) files.push(p)
    }
  }
  walk(join(ROOT, 'src'))
  const calls: Call[] = []
  for (const file of files) {
    const src = readFileSync(file, 'utf8')
    for (const m of src.matchAll(/invoke(?:<[^>]*>)?\(\s*'([a-z_]+)'\s*(,\s*)?/g)) {
      const after = m.index! + m[0].length
      const call: Call = { file: file.slice(ROOT.length + 1), cmd: m[1] }
      if (m[2] && src[after] === '{') call.args = objectKeys(src, after).keys
      calls.push(call)
    }
  }
  return calls
}

const registered = registeredCommands()
const sigs = commandSignatures()
const calls = frontendCalls()

describe('frontend ↔ backend command contract', () => {
  it('finds the calls it is meant to check', () => {
    expect(registered.size).toBeGreaterThan(30)
    expect(calls.length).toBeGreaterThan(40)
  })

  it('every registered command has a signature the checks can read', () => {
    expect([...registered].filter(cmd => !sigs.has(cmd))).toEqual([])
  })

  it('every invoked command is registered in generate_handler!', () => {
    const missing = calls.filter(c => !registered.has(c.cmd) && !KNOWN_GAPS[c.cmd])
    expect(missing.map(c => `${c.cmd} (${c.file})`)).toEqual([])
  })

  it('every call passes exactly the top-level arguments the command takes', () => {
    const bad: string[] = []
    for (const c of calls) {
      const sig = sigs.get(c.cmd)
      if (!sig || KNOWN_GAPS[`${c.cmd}.args`]) continue
      const sent = [...(c.args?.keys() ?? [])].sort()
      const want = [...sig.params].sort()
      if (sent.join() !== want.join()) bad.push(`${c.cmd} (${c.file}): sent [${sent}] want [${want}]`)
    }
    expect(bad).toEqual([])
  })

  it('inline input objects only use fields the input struct declares', () => {
    const bad: string[] = []
    for (const c of calls) {
      const struct = sigs.get(c.cmd)?.inputStruct
      const input = c.args?.get('input')
      if (!struct || !input?.startsWith('{')) continue // shorthand `{ input }` is typed by TS
      const fields = structFields(struct)
      for (const key of objectKeys(input, 0).keys.keys()) {
        if (!fields.includes(key) && !KNOWN_GAPS[`${c.cmd}.input.${key}`]) bad.push(`${c.cmd}.input.${key} (${c.file})`)
      }
    }
    expect(bad).toEqual([])
  })

  it('every input struct is camelCase and rejects unknown fields', () => {
    const structs = [...COMMAND_RS.matchAll(/((?:#\[[^\]]*\]\s*)+)(?:pub\s+)?struct (\w+Input)\b/g)]
    expect(structs.length).toBeGreaterThan(5)
    for (const [, attrs, name] of structs) {
      expect(attrs, name).toContain('rename_all = "camelCase"')
      expect(attrs, name).toContain('deny_unknown_fields')
    }
  })

  it('known gaps are still gaps (remove entries once fixed)', () => {
    for (const key of Object.keys(KNOWN_GAPS).filter(k => !k.includes('.'))) {
      expect(registered.has(key), `${key} is registered now; drop it from KNOWN_GAPS`).toBe(false)
    }
  })
})
