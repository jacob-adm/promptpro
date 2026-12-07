import { describe, it, expect, vi } from 'vitest'
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))
import { migrateLegacy, LEGACY_KEYS, type Invoke } from './workspace'

function storage(init: Record<string, string>): Storage {
  const m = new Map(Object.entries(init))
  return {
    getItem: k => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: k => void m.delete(k),
    clear: () => m.clear(),
    key: i => [...m.keys()][i] ?? null,
    get length() { return m.size },
  }
}

/** In-memory stand-in for the four backend commands the migration uses. */
function backend(pad = '', apps = ['1Password']) {
  const pins: string[] = []
  let scratchpad = pad
  let settings = { paused: false, ignoredApps: apps, minChars: 2, maxBytes: 100000, maxItems: 500 }
  const call = vi.fn(async (cmd: string, args?: Record<string, unknown>): Promise<unknown> => {
    switch (cmd) {
      case 'pin_text': pins.unshift(args!.text as string); return true
      case 'get_scratchpad': return scratchpad
      case 'set_scratchpad': scratchpad = args!.text as string; return
      case 'get_capture_settings': return settings
      case 'set_capture_settings': settings = args!.settings as typeof settings; return
      default: throw new Error(`unexpected ${cmd}`)
    }
  })
  return { call: call as typeof call & Invoke, pins, get scratchpad() { return scratchpad }, get settings() { return settings } }
}

describe('legacy browser-storage migration', () => {
  it('moves pins (keeping their order), scratchpad and ignored apps, then clears the keys', async () => {
    const s = storage({
      [LEGACY_KEYS.pins]: JSON.stringify(['newest', 'oldest', 42]),
      [LEGACY_KEYS.scratchpad]: 'draft notes',
      [LEGACY_KEYS.ignoredApps]: JSON.stringify(['Signal', '1PASSWORD']),
    })
    const b = backend()
    await migrateLegacy(s, b.call)
    expect(b.pins).toEqual(['newest', 'oldest'])
    expect(b.scratchpad).toBe('draft notes')
    expect(b.settings.ignoredApps).toEqual(['1Password', 'Signal'])
    expect(s.length).toBe(0)
  })

  it('never overwrites a scratchpad already in the database', async () => {
    const s = storage({ [LEGACY_KEYS.scratchpad]: 'old browser copy' })
    const b = backend('saved in db')
    await migrateLegacy(s, b.call)
    expect(b.scratchpad).toBe('saved in db')
    expect(s.length).toBe(0)
  })

  it('keeps a key when its copy fails, so the next launch retries', async () => {
    const s = storage({ [LEGACY_KEYS.pins]: JSON.stringify(['a']) })
    const call = vi.fn().mockRejectedValue("db locked") as unknown as Invoke
    await expect(migrateLegacy(s, call)).rejects.toBe('db locked')
    expect(s.getItem(LEGACY_KEYS.pins)).not.toBeNull()
  })

  it('does nothing when there is nothing to move', async () => {
    const b = backend()
    await migrateLegacy(storage({}), b.call)
    expect(b.call).not.toHaveBeenCalled()
  })
})
