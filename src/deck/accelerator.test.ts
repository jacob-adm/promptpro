import { describe, it, expect } from 'vitest'
import { toAccelerator } from './accelerator'

const ev = (code: string, mods: Partial<Record<'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey', boolean>> = {}) =>
  ({ code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods })

describe('toAccelerator', () => {
  it('builds modifier+key combos in a fixed order', () => {
    expect(toAccelerator(ev('Digit1', { altKey: true, metaKey: true }))).toBe('Cmd+Alt+1')
    expect(toAccelerator(ev('KeyP', { ctrlKey: true, shiftKey: true }))).toBe('Ctrl+Shift+P')
    expect(toAccelerator(ev('F5', { altKey: true }))).toBe('Alt+F5')
  })

  it('rejects modifier-only presses, bare keys and Shift-only combos', () => {
    expect(toAccelerator(ev('MetaLeft', { metaKey: true }))).toBeNull()
    expect(toAccelerator(ev('KeyA'))).toBeNull()
    expect(toAccelerator(ev('KeyA', { shiftKey: true }))).toBeNull()
  })
})
