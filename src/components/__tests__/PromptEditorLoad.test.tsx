import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { PromptEditor } from '../PromptEditor';
import { usePromptStore } from '../../state/promptStore';
import { useVersionStore } from '../../state/versionStore';

vi.mock('@tauri-apps/api/tauri', () => ({ invoke: vi.fn(async () => []) }));
vi.mock('../../utils/audioFeedback', () => ({ sound: { play: vi.fn() } }));

const saved = {
  id: 'p1', user_id: 'u', text: 'Summarise this thread', category: 'Writing/Email', context_id: 'default',
  tags: [], is_favorite: false, created_at: '2026-11-19T10:00:00Z', updated_at: '2026-11-19T10:00:00Z',
};

describe('PromptEditor', () => {
  beforeEach(() => {
    usePromptStore.setState({ prompts: [saved], selectedPrompt: null });
    useVersionStore.setState({ versions: [], selectedVersion: null });
  });

  it('shows the text and category of the prompt it opens', async () => {
    render(<PromptEditor promptId="p1" />);
    await waitFor(() => expect((screen.getByLabelText(/prompt/i, { selector: 'textarea' }) as HTMLTextAreaElement).value).toBe('Summarise this thread'));
    expect((document.getElementById('prompt-category') as HTMLInputElement).value).toBe('Writing/Email');
  });

  it('starts empty for a new prompt', () => {
    render(<PromptEditor />);
    expect((document.getElementById('prompt-main-textarea') as HTMLTextAreaElement).value).toBe('');
  });
});
