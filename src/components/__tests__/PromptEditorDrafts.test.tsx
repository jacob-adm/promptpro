import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { PromptEditor } from '../PromptEditor';
import { usePromptStore } from '../../state/promptStore';
import { useVersionStore } from '../../state/versionStore';
import { loadDraft, saveDraft } from '../../utils/drafts';

vi.mock('@tauri-apps/api/tauri', () => ({ invoke: vi.fn(async () => []) }));
vi.mock('../../utils/audioFeedback', () => ({ sound: { play: vi.fn() } }));

const saved = {
  id: 'p1', user_id: 'u', text: 'Summarise this thread', category: 'Writing/Email', context_id: 'default',
  tags: [], is_favorite: false, created_at: '2026-11-19T10:00:00Z', updated_at: '2026-11-19T10:00:00Z',
};
const textarea = () => document.getElementById('prompt-main-textarea') as HTMLTextAreaElement;

describe('PromptEditor drafts and save shortcuts', () => {
  let createPrompt = vi.fn<(input: unknown) => Promise<void>>();
  let updatePrompt = vi.fn<(input: unknown) => Promise<void>>();

  beforeEach(() => {
    localStorage.clear();
    createPrompt = vi.fn<(input: unknown) => Promise<void>>(async () => {});
    updatePrompt = vi.fn<(input: unknown) => Promise<void>>(async () => {});
    usePromptStore.setState({ prompts: [saved], selectedPrompt: null, createPrompt, updatePrompt } as never);
    useVersionStore.setState({ versions: [], selectedVersion: null });
  });

  it('keeps what is typed in a new prompt and restores it after the editor is closed', () => {
    render(<PromptEditor />);
    fireEvent.change(textarea(), { target: { value: 'Draft I have not saved' } });
    expect(loadDraft()?.text).toBe('Draft I have not saved');
    cleanup(); // the window goes away, as on quit
    render(<PromptEditor />);
    expect(textarea().value).toBe('Draft I have not saved');
  });

  it('restores unsaved edits to an existing prompt over the saved text', async () => {
    saveDraft('p1', { text: 'Summarise this thread in 3 bullets', category: 'Writing/Email', contextId: 'default' });
    render(<PromptEditor promptId="p1" />);
    await waitFor(() => expect(textarea().value).toBe('Summarise this thread in 3 bullets'));
  });

  it('drops a draft that matches the saved prompt', async () => {
    saveDraft('p1', { text: 'Summarise this thread', category: 'Writing/Email', contextId: 'default' });
    render(<PromptEditor promptId="p1" />);
    await waitFor(() => expect(textarea().value).toBe('Summarise this thread'));
    expect(loadDraft('p1')).toBeNull();
  });

  it.each([['s', 'Cmd+S'], ['Enter', 'Cmd+Enter']])('saves with %s (%s) and clears the draft', async key => {
    render(<PromptEditor />);
    fireEvent.change(textarea(), { target: { value: 'Save me' } });
    fireEvent.keyDown(textarea(), { key, metaKey: true });
    await waitFor(() => expect(createPrompt).toHaveBeenCalledWith({ text: 'Save me', category: 'Coding', contextId: '' }));
    await waitFor(() => expect(loadDraft()).toBeNull());
  });

  it('saves with Ctrl+S on other systems and edits an existing prompt', async () => {
    render(<PromptEditor promptId="p1" />);
    await waitFor(() => expect(textarea().value).toBe('Summarise this thread'));
    fireEvent.change(textarea(), { target: { value: 'Summarise briefly' } });
    fireEvent.keyDown(textarea(), { key: 's', ctrlKey: true });
    await waitFor(() => expect(updatePrompt).toHaveBeenCalledWith({ id: 'p1', text: 'Summarise briefly', category: 'Writing/Email', contextId: 'default' }));
    await waitFor(() => expect(loadDraft('p1')).toBeNull());
  });

  it('keeps the draft when saving fails', async () => {
    createPrompt.mockRejectedValueOnce(new Error('disk full'));
    render(<PromptEditor />);
    fireEvent.change(textarea(), { target: { value: 'Do not lose me' } });
    fireEvent.keyDown(textarea(), { key: 's', metaKey: true });
    await waitFor(() => expect(createPrompt).toHaveBeenCalled());
    expect(loadDraft()?.text).toBe('Do not lose me');
  });

  it('a plain S or Enter is just typing', () => {
    render(<PromptEditor />);
    fireEvent.keyDown(textarea(), { key: 's' });
    fireEvent.keyDown(textarea(), { key: 'Enter' });
    expect(createPrompt).not.toHaveBeenCalled();
    expect(screen.queryByText(/cannot be empty/i)).toBeNull();
  });
});
