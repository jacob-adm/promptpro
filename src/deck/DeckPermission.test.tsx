import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { invoke } from '@tauri-apps/api/tauri'
import { DeckWindow } from './DeckWindow'

vi.mock('@tauri-apps/api/tauri', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(() => Promise.resolve(() => {})) }))

const mockInvoke = vi.mocked(invoke)
const PROMPT = { id: 'p1', user_id: 'u', text: 'Send [AUTOSUBMIT]', category: 'General', context_id: 'default',
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', last_used: null, is_favorite: false }
const REQUEST = { directives: { fileReads: ['/etc/hostname'], fileWrites: ['/tmp/out.txt', '~/.zshrc', 'notes.txt'], autoSubmit: true },
  writes: [
    { path: '/tmp/out.txt', resolved: '/tmp/out.txt', protected: false },
    { path: '~/.zshrc', resolved: '/home/me/.zshrc', protected: true },
    { path: 'notes.txt', resolved: null, protected: true },
  ],
  preview: 'Send [file: /etc/hostname]' }

function backend(request: typeof REQUEST | null) {
  mockInvoke.mockImplementation(async (cmd: string) => {
    switch (cmd) {
      case 'get_prompts': return [PROMPT]
      case 'get_inbox': return []
      case 'get_deck_target': return { app: null, contextId: null, method: 'paste' }
      case 'get_contexts': return []
      case 'preview_prompt': return 'Send'
      case 'prompt_permission': return request
      case 'prompt_variables': return []
      default: return undefined
    }
  })
}

const calls = (cmd: string) => mockInvoke.mock.calls.filter(([c]) => c === cmd)

async function useFirstPrompt() {
  fireEvent.keyDown(await screen.findByLabelText('Search prompts'), { key: 'Enter' })
}

describe('Command Deck: prompts that do more than insert text', () => {
  beforeEach(() => { mockInvoke.mockReset() })

  it('asks before it types a prompt out, because a line break presses Enter', async () => {
    backend({ ...REQUEST, directives: { fileReads: [], fileWrites: [], autoSubmit: false, typesText: true }, writes: [] } as typeof REQUEST)
    render(<DeckWindow />)
    await useFirstPrompt()
    expect(await screen.findByText(/Types its text key by key/)).toBeInTheDocument()
    expect(calls('inject_prompt')).toHaveLength(0)
  })

  it('asks first, says what the prompt reads, writes and sends, and inserts nothing yet', async () => {
    backend(REQUEST)
    render(<DeckWindow />)
    await screen.findByText(/Send/)
    await useFirstPrompt()
    expect(await screen.findByRole('alertdialog')).toBeTruthy()
    expect(screen.getByText('/etc/hostname')).toBeTruthy()
    expect(screen.getByText('/tmp/out.txt')).toBeTruthy()
    expect(screen.getByText(/Presses Enter after inserting/)).toBeTruthy()
    expect(screen.getByLabelText('Text it will insert').textContent).toBe('Send [file: /etc/hostname]')
    expect(calls('inject_prompt')).toHaveLength(0)
  })

  it('allows and then uses it', async () => {
    backend(REQUEST)
    render(<DeckWindow />)
    await screen.findByText(/Send/)
    await useFirstPrompt()
    fireEvent.click(await screen.findByRole('button', { name: 'Allow and use' }))
    await waitFor(() => expect(calls('inject_prompt')).toHaveLength(1))
    expect(calls('allow_prompt')[0][1]).toEqual({ promptId: 'p1', protectedPaths: [] })
  })

  it('shows resolved paths and confirms a protected one only when its box is ticked', async () => {
    backend(REQUEST)
    render(<DeckWindow />)
    await screen.findByText(/Send/)
    await useFirstPrompt()
    expect(await screen.findByText('/home/me/.zshrc')).toBeTruthy()
    expect(screen.getByText(/a relative path, so it is never written/)).toBeTruthy()
    const boxes = screen.getAllByLabelText('Allow writing to this exact path')
    expect(boxes).toHaveLength(1)
    fireEvent.click(boxes[0])
    fireEvent.click(screen.getByRole('button', { name: 'Allow and use' }))
    await waitFor(() => expect(calls('inject_prompt')).toHaveLength(1))
    expect(calls('allow_prompt')[0][1]).toEqual({ promptId: 'p1', protectedPaths: ['~/.zshrc'] })
  })

  it('does nothing on Cancel', async () => {
    backend(REQUEST)
    render(<DeckWindow />)
    await screen.findByText(/Send/)
    await useFirstPrompt()
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(calls('allow_prompt')).toHaveLength(0)
    expect(calls('inject_prompt')).toHaveLength(0)
  })

  it('uses an allowed prompt at once', async () => {
    backend(null)
    render(<DeckWindow />)
    await screen.findByText(/Send/)
    await useFirstPrompt()
    await waitFor(() => expect(calls('inject_prompt')).toHaveLength(1))
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })
})
