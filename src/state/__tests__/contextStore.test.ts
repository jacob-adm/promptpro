import { beforeEach, describe, expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/tauri'
import { useContextStore } from '../contextStore'

vi.mock('@tauri-apps/api/tauri', () => ({ invoke: vi.fn() }))

const all = [{ id: 'c1', name: 'Client', userId: 'u' }, { id: 'default', name: 'Default Context', userId: 'u' }]

beforeEach(() => {
  vi.mocked(invoke).mockReset()
  useContextStore.setState({ contexts: all, selectedContextId: 'c1', isLoading: false })
})

describe('refreshContexts, after a change made outside the window', () => {
  it('keeps the active context while it exists, and goes to the default when it was deleted', async () => {
    vi.mocked(invoke).mockResolvedValueOnce([{ ...all[0], name: 'Customer' }, all[1]])
    await useContextStore.getState().refreshContexts()
    expect(useContextStore.getState()).toMatchObject({ selectedContextId: 'c1', contexts: [{ name: 'Customer' }, { id: 'default' }] })

    vi.mocked(invoke).mockResolvedValueOnce([all[1]])
    await useContextStore.getState().refreshContexts()
    expect(useContextStore.getState().selectedContextId).toBe('default')
  })

  it('leaves everything as it was when the library cannot be read', async () => {
    vi.mocked(invoke).mockRejectedValueOnce(new Error('locked'))
    await useContextStore.getState().refreshContexts()
    expect(useContextStore.getState()).toMatchObject({ contexts: all, selectedContextId: 'c1' })
  })
})
