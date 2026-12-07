import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { invoke } from '@tauri-apps/api/tauri'
import { AlwaysStrip } from '../SettingsPage'

vi.mock('@tauri-apps/api/tauri', () => ({ invoke: vi.fn() }))
const mockInvoke = vi.mocked(invoke)

describe('Settings: always strip hidden characters', () => {
  let saved: string[] = []
  beforeEach(() => {
    saved = ['tray']
    mockInvoke.mockReset()
    mockInvoke.mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'get_always_strip') return saved
      if (cmd === 'set_always_strip') {
        const { source, on } = args as { source: string; on: boolean }
        saved = [...saved.filter(s => s !== source), ...(on ? [source] : [])].sort()
        return saved
      }
    })
  })

  it('shows each source as saved and turns one on or off', async () => {
    render(<AlwaysStrip />)
    const tray = screen.getByRole('checkbox', { name: 'Always strip: The tray menu' }) as HTMLInputElement
    await waitFor(() => expect(tray.checked).toBe(true))
    const hotkey = screen.getByRole('checkbox', { name: "Always strip: A prompt's own hotkey" }) as HTMLInputElement
    expect(hotkey.checked).toBe(false)

    fireEvent.click(hotkey)
    await waitFor(() => expect(hotkey.checked).toBe(true))
    expect(mockInvoke).toHaveBeenCalledWith('set_always_strip', { source: 'hotkey', on: true })
    fireEvent.click(tray)
    await waitFor(() => expect(tray.checked).toBe(false))
    expect(saved).toEqual(['hotkey'])
  })
})
