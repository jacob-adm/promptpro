import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const prompts = ['Hail Sagan', 'Keep me'].map((text, i) => ({ id: `p${i}`, text, category: 'Coding', context_id: 'default', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', is_favorite: false, tags: [] }));
vi.mock('@tauri-apps/api/tauri', () => ({
  invoke: vi.fn(async (cmd: string) => cmd === 'get_prompts' ? prompts : cmd === 'preview_template' ? { text: '', sampleClipboard: false, sampleSelection: false } : cmd === 'delete_prompt' ? null : []),
}));
const ask = vi.fn(async (_question: string) => true);
vi.mock('../../utils/ask', () => ({ ask: (question: string) => ask(question) }));
vi.mock('../../utils/audioFeedback', () => ({ sound: { play: vi.fn() } }));

import { HomePage } from '../HomePage';
import { usePromptStore } from '../../state/promptStore';
import { loadDraft } from '../../utils/drafts';

const editor = () => document.getElementById('prompt-main-textarea') as HTMLTextAreaElement;
const open = async (text: string) => {
  fireEvent.click(await screen.findByText(text, { selector: 'h3, p, span, div' }));
  await waitFor(() => expect(editor().value).toBe(text));
};
const remove = async (n: number) => fireEvent.click((await screen.findAllByLabelText('Delete this prompt'))[n]);

describe('Deleting a prompt from the list', () => {
  beforeEach(() => {
    localStorage.clear(); ask.mockClear();
    Element.prototype.scrollIntoView = () => {}; // jsdom has none
    usePromptStore.setState({ prompts: prompts as never, isLoading: false });
    render(<MemoryRouter><HomePage /></MemoryRouter>);
  });
  afterEach(cleanup);

  it('empties the editor when the deleted prompt is open in it', async () => {
    await open('Hail Sagan');
    await remove(0);
    await waitFor(() => expect(editor().value).toBe(''));
    expect(screen.queryByText('Update Prompt')).toBeNull();
    expect(ask.mock.calls[0][0]).not.toMatch(/unsaved/);
  });

  it('leaves the editor alone when another prompt is deleted', async () => {
    await open('Hail Sagan');
    await remove(1);
    await waitFor(() => expect(screen.queryByText('Keep me')).toBeNull());
    expect(editor().value).toBe('Hail Sagan');
  });

  it('says that there are unsaved changes, and keeps them for when the prompt is restored', async () => {
    await open('Hail Sagan');
    fireEvent.change(editor(), { target: { value: 'Hail Sagan, twice' } });
    await waitFor(() => expect(loadDraft('p0')?.text).toBe('Hail Sagan, twice'));
    await remove(0);
    await waitFor(() => expect(editor().value).toBe(''));
    expect(ask.mock.calls[0][0]).toMatch(/unsaved changes/);
    expect(loadDraft('p0')?.text).toBe('Hail Sagan, twice');
  });
});
