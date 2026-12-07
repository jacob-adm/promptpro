import { afterEach, describe, expect, it, vi } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { ask } from '../ask'

describe('ask', () => {
  afterEach(() => { vi.restoreAllMocks() })

  // Tauri 1 replaces window.confirm with a native dialog that returns a Promise.
  it('waits for a Cancel answered in a native dialog', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(Promise.resolve(false) as unknown as boolean)
    expect(await ask('Delete?')).toBe(false)
  })

  it('returns OK answered in a native dialog', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(Promise.resolve(true) as unknown as boolean)
    expect(await ask('Delete?')).toBe(true)
  })

  it('works with a browser confirm too', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    expect(await ask('Delete?')).toBe(false)
  })

  it('is the only way the app asks: no bare confirm() in src', () => {
    const files = (dir: string): string[] => readdirSync(dir).flatMap(n => {
      const p = join(dir, n)
      return statSync(p).isDirectory() ? (n === '__tests__' ? [] : files(p)) : /\.tsx?$/.test(n) ? [p] : []
    })
    const bare = files('src').filter(f => !f.endsWith('utils/ask.ts') && /(^|[^\w.])confirm\(/m.test(readFileSync(f, 'utf8')))
    expect(bare).toEqual([])
  })
})
