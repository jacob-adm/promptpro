import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { invoke } from '@tauri-apps/api/tauri'
import { CLIP_QUEUE_HOTKEY, HotkeyField } from './HotkeyField'

vi.mock('@tauri-apps/api/tauri', () => ({ invoke: vi.fn(async () => []) }))

describe('HotkeyField', () => {
  it('records a combo without passing it on to the shortcuts of the window', async () => {
    const onWindow = vi.fn()
    window.addEventListener('keydown', onWindow)
    render(<HotkeyField promptId={CLIP_QUEUE_HOTKEY} label="Add clipboard to the clip queue" />)
    const field = screen.getByRole('button', { name: 'Record add clipboard to the clip queue' })
    fireEvent.click(field)
    expect(document.activeElement).toBe(field)
    fireEvent.keyDown(field, { key: 'k', code: 'KeyK', ctrlKey: true, altKey: true })
    await waitFor(() => expect(field.textContent).toBe('Ctrl+Alt+K'))
    expect(invoke).toHaveBeenCalledWith('set_prompt_hotkey', { promptId: 'clip-queue', accelerator: 'Ctrl+Alt+K' })
    expect(onWindow).not.toHaveBeenCalled()
    window.removeEventListener('keydown', onWindow)
  })
})
