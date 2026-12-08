import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { invoke } from '@tauri-apps/api/tauri'
import { DeckWindow } from './DeckWindow'

vi.mock('@tauri-apps/api/tauri', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(() => Promise.resolve(() => {})) }))

const mockInvoke = vi.mocked(invoke)
const TEXT = 'write about {{topic}} for [PROMPTOPTIONS="Audience" OPTIONS="engineers|lawyers"] at {{tone=formal}}'
const PROMPT = { id: 'p1', user_id: 'u', text: TEXT, category: 'General', context_id: 'default',
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', last_used: null, is_favorite: false }
const SPECS = [
  { name: 'topic' },
  { name: 'Audience', default_value: 'engineers', options: ['engineers', 'lawyers'] },
  { name: 'tone', default_value: 'formal' },
]

let fill: { promptId: string; method: string } | null = null
let permission: unknown = null

beforeEach(() => {
  fill = null
  permission = null
  mockInvoke.mockReset()
  mockInvoke.mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
    switch (cmd) {
      case 'get_prompts': return [PROMPT]
      case 'get_inbox': return []
      case 'get_deck_target': return { app: null, contextId: null, method: 'paste' }
      case 'get_contexts': return []
      case 'preview_prompt': return TEXT
      case 'prompt_permission': return permission
      case 'prompt_variables': return SPECS
      case 'deck_fill': return fill
      case 'preview_template': {
        const v = (args?.variables ?? {}) as Record<string, string>
        return { text: `write about ${v.topic ?? '{{topic}}'} for ${v.Audience ?? 'engineers'} at ${v.tone ?? 'formal'}` }
      }
      default: return undefined
    }
  })
})

const calls = (cmd: string) => mockInvoke.mock.calls.filter(([c]) => c === cmd)

async function useWithAltEnter() {
  fireEvent.keyDown(await screen.findByLabelText('Search prompts'), { key: 'Enter', altKey: true })
  return screen.findByRole('form', { name: 'Fill in the blanks' })
}

describe('Command Deck: a prompt with blanks', () => {
  it('asks for each blank, with defaults and choices, and inserts nothing yet', async () => {
    render(<DeckWindow />)
    await useWithAltEnter()
    expect((screen.getByLabelText(/topic/) as HTMLInputElement).value).toBe('')
    expect((screen.getByLabelText('Audience') as HTMLSelectElement).value).toBe('engineers')
    expect((screen.getByLabelText('tone') as HTMLInputElement).value).toBe('formal')
    expect(screen.getByRole('button', { name: 'Copy' })).toHaveProperty('disabled', true)
    expect(calls('inject_prompt')).toHaveLength(0)
  })

  it('starts a choice list without a default on its first choice, and sends that choice', async () => {
    const base = mockInvoke.getMockImplementation()!
    mockInvoke.mockImplementation(async (cmd, args) =>
      cmd === 'prompt_variables' ? [{ name: 'length', options: ['short', 'long'] }] : base(cmd, args))
    render(<DeckWindow />)
    await useWithAltEnter()
    expect((screen.getByLabelText(/length/) as HTMLSelectElement).value).toBe('short')
    const copy = screen.getByRole('button', { name: 'Copy' })
    expect(copy).toHaveProperty('disabled', false)
    fireEvent.click(copy)
    await waitFor(() => expect(calls('inject_prompt')).toHaveLength(1))
    expect(calls('inject_prompt')[0][1]).toMatchObject({ variables: { length: 'short' } })
  })

  it('inserts the prompt filled with the answers, after showing the filled text', async () => {
    render(<DeckWindow />)
    await useWithAltEnter()
    fireEvent.change(screen.getByLabelText(/topic/), { target: { value: 'caching' } })
    fireEvent.change(screen.getByLabelText('Audience'), { target: { value: 'lawyers' } })
    await waitFor(() => expect(screen.getByLabelText('Text it will insert').textContent).toBe('write about caching for lawyers at formal'))
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    await waitFor(() => expect(calls('inject_prompt')).toHaveLength(1))
    expect(calls('inject_prompt')[0][1]).toEqual({ promptId: 'p1', method: 'clipboard', variables: { topic: 'caching', Audience: 'lawyers', tone: 'formal' }, hidden: 'ask' })
  })

  it('keeps a required blank required, and an emptied default falls back to the default', async () => {
    render(<DeckWindow />)
    await useWithAltEnter()
    fireEvent.change(screen.getByLabelText(/topic/), { target: { value: '   ' } })
    fireEvent.submit(screen.getByRole('form', { name: 'Fill in the blanks' }))
    expect(calls('inject_prompt')).toHaveLength(0)
    fireEvent.change(screen.getByLabelText(/topic/), { target: { value: 'caching' } })
    fireEvent.change(screen.getByLabelText('tone'), { target: { value: '' } })
    fireEvent.submit(screen.getByRole('form', { name: 'Fill in the blanks' }))
    await waitFor(() => expect(calls('inject_prompt')).toHaveLength(1))
    expect(calls('inject_prompt')[0][1]).toMatchObject({ variables: { topic: 'caching', Audience: 'engineers' } })
    expect((calls('inject_prompt')[0][1] as { variables: Record<string, string> }).variables).not.toHaveProperty('tone')
  })

  it('goes back to the list on Esc, having inserted nothing', async () => {
    render(<DeckWindow />)
    const form = await useWithAltEnter()
    fireEvent.keyDown(form, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Fill in the blanks' })).toBeNull())
    expect(screen.getByRole('listbox')).toBeTruthy()
    expect(calls('inject_prompt')).toHaveLength(0)
    expect(calls('hide_deck')).toHaveLength(0)
  })
})

describe('Command Deck: a hotkey or the tray used a prompt with blanks', () => {
  it('opens on that prompt\'s form, and inserts with the method the hotkey picked', async () => {
    fill = { promptId: 'p1', method: 'type' }
    render(<DeckWindow />)
    await screen.findByRole('form', { name: 'Fill in the blanks' })
    expect(calls('inject_prompt')).toHaveLength(0)
    fireEvent.change(screen.getByLabelText(/topic/), { target: { value: 'caching' } })
    fireEvent.click(screen.getByRole('button', { name: 'Type' }))
    await waitFor(() => expect(calls('inject_prompt')).toHaveLength(1))
    expect(calls('inject_prompt')[0][1]).toMatchObject({ promptId: 'p1', method: 'type', variables: { topic: 'caching' } })
  })

  it('asks about what the prompt does first, when it was not allowed before', async () => {
    fill = { promptId: 'p1', method: 'paste' }
    permission = { directives: { fileReads: [], fileWrites: [], autoSubmit: true }, writes: [], preview: TEXT }
    render(<DeckWindow />)
    expect(await screen.findByRole('alertdialog')).toBeTruthy()
    expect(screen.queryByRole('form', { name: 'Fill in the blanks' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Allow and use' }))
    await screen.findByRole('form', { name: 'Fill in the blanks' })
    expect(calls('allow_prompt')).toHaveLength(1)
    expect(calls('inject_prompt')).toHaveLength(0)
  })

  it('opens on the list as usual when nothing is waiting', async () => {
    render(<DeckWindow />)
    await screen.findByRole('listbox')
    await waitFor(() => expect(calls('deck_fill')).toHaveLength(1))
    expect(screen.queryByRole('form', { name: 'Fill in the blanks' })).toBeNull()
  })
})
