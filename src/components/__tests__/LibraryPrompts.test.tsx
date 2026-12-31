import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { invoke } from '@tauri-apps/api/tauri'
import { LibraryPrompts } from '../LibraryPrompts'
import { useLibraryStore } from '../../state/libraryStore'
import { usePromptStore } from '../../state/promptStore'

vi.mock('@tauri-apps/api/tauri', () => ({ invoke: vi.fn() }))

const saved = [{ id: 'p1', text: 'Summarise this' }, { id: 'p2', text: 'Translate this' }]
let members: string[]

beforeEach(() => {
  members = []
  vi.mocked(invoke).mockReset()
  vi.mocked(invoke).mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
    if (cmd === 'get_library_prompts') return saved.filter(p => members.includes(p.id))
    if (cmd === 'add_prompt_to_library') { members.push(String(args?.promptId)); return null }
    if (cmd === 'remove_prompt_from_library') { members = members.filter(id => id !== args?.promptId); return null }
    return []
  })
  usePromptStore.setState({ prompts: saved as unknown as ReturnType<typeof usePromptStore.getState>['prompts'], fetchPrompts: async () => {} })
})

const list = () => screen.queryByRole('list', { name: 'Prompts in this library' })

describe('LibraryPrompts', () => {
  it('adds a saved prompt to the library and removes it again', async () => {
    render(<LibraryPrompts libraryId="lib1" />)
    await screen.findByText('No prompts in this library yet.')

    fireEvent.change(screen.getByRole('combobox', { name: 'Add a prompt to this library' }), { target: { value: 'p2' } })
    await waitFor(() => expect(list()?.textContent).toContain('Translate this'))
    expect(invoke).toHaveBeenCalledWith('add_prompt_to_library', { libraryId: 'lib1', promptId: 'p2' })
    expect(screen.queryByRole('option', { name: 'Translate this' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Remove "Translate this" from this library' }))
    await screen.findByText('No prompts in this library yet.')
    expect(invoke).toHaveBeenCalledWith('remove_prompt_from_library', { libraryId: 'lib1', promptId: 'p2' })
  })

  it('shows a prompt that was put in the library outside the window', async () => {
    render(<LibraryPrompts libraryId="lib1" />)
    await screen.findByText('No prompts in this library yet.')
    members = ['p1']
    await act(() => useLibraryStore.getState().refreshLibraries())
    await waitFor(() => expect(list()?.textContent).toContain('Summarise this'))
  })
})
