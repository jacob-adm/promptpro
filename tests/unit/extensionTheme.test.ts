import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

// The theme setting in the real chrome-extension/background.js, with browser storage and the library in memory.
type Fn = (...a: unknown[]) => unknown
function load(library: { theme: string | null; reachable: boolean; old?: boolean }) {
  const stub = (): unknown => new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : stub()), apply: () => Promise.resolve(undefined) })
  const store: Record<string, unknown> = {}
  const local = {
    get: async (keys: string[]) => Object.fromEntries(keys.filter(k => k in store).map(k => [k, store[k]])),
    set: async (items: object) => { Object.assign(store, items) },
  }
  let lastError: object | undefined
  const answer = (msg: { type: string; theme?: string }) => {
    if (library.old) return { status: 'error', error: 'unknown variant' }
    if (msg.type === 'set_theme') library.theme = msg.theme!
    return { status: 'ok', data: { theme: library.theme } }
  }
  const runtime = new Proxy({}, { get: (_t, k) => {
    if (k === 'lastError') return lastError
    if (k === 'sendNativeMessage') return (_host: string, msg: { type: string }, reply: Fn) => {
      if (library.reachable) return reply(answer(msg))
      lastError = { message: 'not found' }
      reply(undefined)
      lastError = undefined
    }
    return stub()
  } })
  const chrome = new Proxy({}, { get: (_t, k) => (k === 'runtime' ? runtime : k === 'storage' ? { local, onChanged: stub() } : stub()) })
  const context = vm.createContext({ chrome, console, setTimeout, clearTimeout, URL, navigator: {}, crypto, structuredClone })
  Object.assign(context, { self: context, importScripts: (...files: string[]) => files.forEach(f => vm.runInContext(readFileSync(`chrome-extension/${f}`, 'utf8'), context)) })
  vm.runInContext(readFileSync('chrome-extension/background.js', 'utf8'), context)
  const { syncTheme } = context as unknown as { syncTheme: (request: object) => Promise<string> }
  return (chosen?: string) => syncTheme(chosen ? { type: 'set_theme', theme: chosen } : { type: 'get_theme' })
}

describe('the theme the extension shares with the app', () => {
  it('writes a choice into the library and takes over a later one made in the app', async () => {
    const library = { theme: null as string | null, reachable: true }
    const sync = load(library)
    expect(await sync()).toBe('system')
    expect(library.theme).toBeNull()
    expect(await sync('light')).toBe('light')
    expect(library.theme).toBe('light')
    library.theme = 'dark'
    expect(await sync()).toBe('dark')
  })

  it('keeps a choice made without the app and sends it when the app is back', async () => {
    const library = { theme: 'dark' as string | null, reachable: true }
    const sync = load(library)
    await sync()
    library.reachable = false
    expect(await sync('light')).toBe('light')
    expect(await sync()).toBe('light')
    expect(library.theme).toBe('dark')
    library.reachable = true
    expect(await sync()).toBe('light')
    expect(library.theme).toBe('light')
  })

  it('sends the first choice too, when it was made before this browser ever reached the app', async () => {
    const library = { theme: 'dark' as string | null, reachable: false }
    const sync = load(library)
    expect(await sync('light')).toBe('light')
    library.reachable = true
    expect(await sync()).toBe('light')
    expect(library.theme).toBe('light')
  })

  it('works beside an older app that has no theme setting', async () => {
    const sync = load({ theme: null, reachable: true, old: true })
    expect(await sync('light')).toBe('light')
    expect(await sync()).toBe('light')
  })
})
