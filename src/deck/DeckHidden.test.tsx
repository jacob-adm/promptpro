import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { invoke } from '@tauri-apps/api/tauri'
import { DeckWindow } from './DeckWindow'

vi.mock('@tauri-apps/api/tauri', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(() => Promise.resolve(() => {})) }))

const mockInvoke = vi.mocked(invoke)
const PROMPT = { id: 'p1', user_id: 'u', text: 'Summarise this', category: 'General', context_id: 'default',
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', last_used: null, is_favorite: false }
// What the backend reports for text holding a zero-width space and a tag character.
const MARKED = 'Summarise⟦U+200B⟧ this⟦U+E0041⟧'
const FOUND = `hidden-characters:${JSON.stringify({ count: 2, marked: MARKED })}`

function backend() {
  mockInvoke.mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
    switch (cmd) {
      case 'get_prompts': return [PROMPT]
      case 'get_inbox': return []
      case 'get_deck_target': return { app: null, contextId: null, method: 'paste' }
      case 'get_contexts': return []
      case 'preview_prompt': return 'Summarise this'
      case 'prompt_permission': return null
      case 'prompt_variables': return []
      case 'inject_prompt': if (args?.hidden === 'ask') throw FOUND; return undefined
      default: return undefined
    }
  })
}

const injects = () => mockInvoke.mock.calls.filter(([c]) => c === 'inject_prompt').map(([, a]) => a)

async function useFirstPrompt() {
  render(<DeckWindow />)
  await screen.findByText(/Summarise/)
  fireEvent.keyDown(await screen.findByLabelText('Search prompts'), { key: 'Enter' })
}

describe('Command Deck: text with hidden characters', () => {
  beforeEach(() => { mockInvoke.mockReset(); backend() })

  it('inserts nothing, shows the characters marked and asks', async () => {
    await useFirstPrompt()
    expect(await screen.findByText('2 hidden characters in this text')).toBeTruthy()
    expect(screen.getByLabelText('Text with hidden characters marked').textContent).toBe(MARKED)
    expect(injects()).toEqual([{ promptId: 'p1', method: 'paste', variables: {}, hidden: 'ask' }])
  })

  it.each([['Strip and insert', 'strip'], ['Insert as is', 'asis']])('%s sends that choice', async (label, hidden) => {
    await useFirstPrompt()
    fireEvent.click(await screen.findByRole('button', { name: label }))
    await waitFor(() => expect(injects()).toHaveLength(2))
    expect(injects()[1]).toEqual({ promptId: 'p1', method: 'paste', variables: {}, hidden })
    expect(screen.queryByText('2 hidden characters in this text')).toBeNull()
  })

  it('Cancel and Escape insert nothing', async () => {
    await useFirstPrompt()
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByText('2 hidden characters in this text')).toBeNull())
    fireEvent.keyDown(screen.getByLabelText('Search prompts'), { key: 'Enter' })
    await screen.findByText('2 hidden characters in this text')
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByText('2 hidden characters in this text')).toBeNull())
    expect(injects().every(a => (a as { hidden?: string }).hidden === 'ask')).toBe(true)
  })

  it('Always strip saves the Deck as a source to strip from, then strips this one', async () => {
    await useFirstPrompt()
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Always strip them in the Command Deck without asking' }))
    fireEvent.click(screen.getByRole('button', { name: 'Strip and insert' }))
    await waitFor(() => expect(injects()).toHaveLength(2))
    const order = mockInvoke.mock.calls.map(([c]) => c).filter(c => c === 'set_always_strip' || c === 'inject_prompt')
    expect(order).toEqual(['inject_prompt', 'set_always_strip', 'inject_prompt'])
    expect(mockInvoke.mock.calls.find(([c]) => c === 'set_always_strip')![1]).toEqual({ source: 'deck', on: true })
    expect(injects()[1]).toEqual({ promptId: 'p1', method: 'paste', variables: {}, hidden: 'strip' })
  })

  it('Strip and insert without the box leaves the setting alone', async () => {
    await useFirstPrompt()
    fireEvent.click(await screen.findByRole('button', { name: 'Strip and insert' }))
    await waitFor(() => expect(injects()).toHaveLength(2))
    expect(mockInvoke.mock.calls.some(([c]) => c === 'set_always_strip')).toBe(false)
  })
})
