import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PromptEditor } from '../PromptEditor';
import { usePromptStore } from '../../state/promptStore';
import { useVersionStore } from '../../state/versionStore';
import { loadDraft } from '../../utils/drafts';
import { invoke } from '@tauri-apps/api/tauri';

vi.mock('@tauri-apps/api/tauri', () => ({ invoke: vi.fn(async () => []) }));
vi.mock('../../utils/audioFeedback', () => ({ sound: { play: vi.fn() } }));

const saved = {
  id: 'p1', user_id: 'u', text: 'Summarise this thread', category: 'Writing/Email', context_id: 'default',
  tags: [], is_favorite: false, created_at: '2026-11-19T10:00:00Z', updated_at: '2026-11-19T10:00:00Z',
};

describe('PromptEditor', () => {
  beforeEach(() => {
    localStorage.clear();
    usePromptStore.setState({ prompts: [saved], selectedPrompt: null });
    useVersionStore.setState({ versions: [], selectedVersion: null });
  });

  it('shows the text and category of the prompt it opens', async () => {
    render(<PromptEditor promptId="p1" />);
    await waitFor(() => expect((screen.getByLabelText(/prompt/i, { selector: 'textarea' }) as HTMLTextAreaElement).value).toBe('Summarise this thread'));
    expect((document.getElementById('prompt-category') as HTMLInputElement).value).toBe('Writing/Email');
  });

  const area = () => document.getElementById('prompt-main-textarea') as HTMLTextAreaElement;
  const category = () => (document.getElementById('prompt-category') as HTMLInputElement).value;

  it('shows a change made outside the editor while nothing is unsaved', async () => {
    render(<PromptEditor promptId="p1" />);
    await waitFor(() => expect(area().value).toBe('Summarise this thread'));
    act(() => usePromptStore.setState({ prompts: [{ ...saved, text: 'Changed by an agent', category: 'Done' }] }));
    expect(area().value).toBe('Changed by an agent');
    expect(category()).toBe('Done');
  });

  it('keeps unsaved text when the prompt is changed or deleted outside the editor', async () => {
    render(<PromptEditor promptId="p1" />);
    await waitFor(() => expect(area().value).toBe('Summarise this thread'));
    fireEvent.change(area(), { target: { value: 'What I am typing' } });
    act(() => usePromptStore.setState({ prompts: [{ ...saved, text: 'Changed by an agent', category: 'Done' }] }));
    expect(area().value).toBe('What I am typing');
    act(() => usePromptStore.setState({ prompts: [] }));
    expect(area().value).toBe('What I am typing');
  });

  const type = (value: string) => fireEvent.change(area(), { target: { value } });
  const outside = (...prompts: object[]) => act(() => usePromptStore.setState({ prompts } as never));

  it('keeps an outside move when the unsaved text is saved', async () => {
    const updatePrompt = vi.fn(async (_input: unknown) => {});
    usePromptStore.setState({ updatePrompt } as never);
    render(<PromptEditor promptId="p1" />);
    await waitFor(() => expect(area().value).toBe('Summarise this thread'));
    type('Mine');
    outside({ ...saved, category: 'Done' });
    expect(area().value).toBe('Mine');
    fireEvent.keyDown(area(), { key: 's', metaKey: true });
    await waitFor(() => expect(updatePrompt).toHaveBeenCalledWith({ id: 'p1', text: 'Mine', category: 'Done', contextId: 'default' }));
  });

  it('shows the outside text once the unsaved edit is undone', async () => {
    render(<PromptEditor promptId="p1" />);
    await waitFor(() => expect(area().value).toBe('Summarise this thread'));
    type('Summarise this threadx');
    outside({ ...saved, text: 'Changed by an agent' });
    expect(area().value).toBe('Summarise this threadx');
    type('Summarise this thread');
    await waitFor(() => expect(area().value).toBe('Changed by an agent'));
    expect(loadDraft('p1')).toBeNull();
  });

  it('keeps what is typed after the prompt was deleted outside, and shows it when the prompt is restored', async () => {
    render(<PromptEditor promptId="p1" />);
    await waitFor(() => expect(area().value).toBe('Summarise this thread'));
    outside();
    type('Typed after the delete');
    expect(loadDraft('p1')?.text).toBe('Typed after the delete');
    outside(saved);
    expect(area().value).toBe('Typed after the delete');
  });

  it('keeps an outside move when a prompt with unsaved text is opened again', async () => {
    const first = render(<PromptEditor promptId="p1" />);
    await waitFor(() => expect(area().value).toBe('Summarise this thread'));
    type('Mine');
    first.unmount();
    usePromptStore.setState({ prompts: [{ ...saved, category: 'Done' }] } as never);
    render(<PromptEditor promptId="p1" />);
    await waitFor(() => expect(area().value).toBe('Mine'));
    expect(category()).toBe('Done');
  });

  it('forgets the draft when the outside text becomes the same as the unsaved text', async () => {
    const first = render(<PromptEditor promptId="p1" />);
    await waitFor(() => expect(area().value).toBe('Summarise this thread'));
    type('Same');
    outside({ ...saved, text: 'Same' });
    expect(loadDraft('p1')).toBeNull();
    first.unmount();
    usePromptStore.setState({ prompts: [{ ...saved, text: 'Newer' }] } as never);
    render(<PromptEditor promptId="p1" />);
    await waitFor(() => expect(area().value).toBe('Newer'));
  });

  it('never stores the old text as unsaved when an outside change arrives', async () => {
    render(<PromptEditor promptId="p1" />);
    await waitFor(() => expect(area().value).toBe('Summarise this thread'));
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    outside({ ...saved, text: 'Changed by an agent', category: 'Done' });
    expect(area().value).toBe('Changed by an agent');
    const drafts = setItem.mock.calls.filter(([key]) => key.startsWith('promptpro-draft:'));
    setItem.mockRestore();
    expect(drafts).toEqual([]);
  });

  it('loads the history again when the open prompt changes outside', async () => {
    render(<PromptEditor promptId="p1" />);
    const loads = () => vi.mocked(invoke).mock.calls.filter(c => c[0] === 'get_prompt_versions').length;
    await waitFor(() => expect(loads()).toBeGreaterThan(0));
    const before = loads();
    outside({ ...saved, text: 'Changed by an agent', updated_at: '2026-12-26T10:00:00Z' });
    await waitFor(() => expect(loads()).toBe(before + 1));
  });

  it('starts empty for a new prompt', () => {
    render(<PromptEditor />);
    expect((document.getElementById('prompt-main-textarea') as HTMLTextAreaElement).value).toBe('');
  });
});
