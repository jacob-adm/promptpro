import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/tauri';
import { PromptList } from '../PromptList';
import { usePromptStore } from '../../state/promptStore';
import { copyText } from '../../utils/clipboard';

vi.mock('@tauri-apps/api/tauri', () => ({ invoke: vi.fn() }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock('../../utils/clipboard', () => ({ copyText: vi.fn() }));
vi.mock('../../utils/audioFeedback', () => ({ sound: { play: vi.fn() } }));

const PROMPT = { id: 'p1', user_id: 'u', text: 'Summarise: {{clipboard}}', category: 'General', context_id: 'default',
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', last_used: null, is_favorite: false };
const mockInvoke = vi.mocked(invoke);

describe('a prompt card copies the filled prompt, or the raw template on request', () => {
  beforeEach(() => {
    mockInvoke.mockReset();
    mockInvoke.mockImplementation(async (cmd: string) => (cmd === 'get_prompts' ? [PROMPT] : undefined));
    vi.mocked(copyText).mockReset();
    usePromptStore.setState({ prompts: [PROMPT] } as never);
  });

  it('Copy fills it in through the same path as the Command Deck', async () => {
    render(<PromptList onPromptSelect={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Copy, filled in' }));
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('copy_prompt', { promptId: 'p1' }));
    expect(copyText).not.toHaveBeenCalled();
  });

  it('Copy raw template copies it as written', async () => {
    render(<PromptList onPromptSelect={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Copy raw template' }));
    expect(copyText).toHaveBeenCalledWith('Summarise: {{clipboard}}');
    expect(mockInvoke).not.toHaveBeenCalledWith('copy_prompt', expect.anything());
  });
});
