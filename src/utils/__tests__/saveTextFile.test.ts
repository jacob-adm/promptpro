import { describe, it, expect, vi, beforeEach } from 'vitest'
import { invoke } from '@tauri-apps/api/tauri'
import { saveTextFile } from '../saveTextFile'

vi.mock('@tauri-apps/api/tauri', () => ({ invoke: vi.fn() }))

describe('saveTextFile', () => {
  beforeEach(() => { vi.mocked(invoke).mockReset() })

  it('sends only a suggested name and the text; the backend picks the path with its own dialog', async () => {
    vi.mocked(invoke).mockResolvedValue('/home/me/queue.json')
    expect(await saveTextFile('queue.json', '["a"]')).toBe('/home/me/queue.json')
    expect(invoke).toHaveBeenCalledWith('save_text_file', { defaultName: 'queue.json', text: '["a"]' })
  })

  it('resolves to null when the dialog is cancelled', async () => {
    vi.mocked(invoke).mockResolvedValue(null)
    expect(await saveTextFile('queue.json', '["a"]')).toBeNull()
  })
})
