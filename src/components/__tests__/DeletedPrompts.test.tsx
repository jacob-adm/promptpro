import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/tauri';
import { toast } from 'sonner';
import { DeletedPrompts } from '../DeletedPrompts';
import { usePromptStore } from '../../state/promptStore';

vi.mock('@tauri-apps/api/tauri', () => ({ invoke: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const mockInvoke = vi.mocked(invoke);
const gone = { id: 'p1', text: 'a lost prompt', category: 'Writing', is_favorite: false, versions: 2, deleted_at: '2026-12-22T10:00:00Z' };
let deleted: (typeof gone)[];
let refuse: string | null;

describe('DeletedPrompts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    deleted = [gone];
    refuse = null;
    usePromptStore.setState({ prompts: [] });
    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'get_deleted_prompts') return deleted;
      if (cmd === 'get_prompts') return [];
      if (refuse) throw refuse;
      deleted = [];
      return undefined;
    });
  });

  it('shows nothing when no prompt was deleted', async () => {
    deleted = [];
    const { container } = render(<DeletedPrompts />);
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('get_deleted_prompts'));
    expect(container.innerHTML).toBe('');
  });

  it('lists a prompt deleted while the page is open', async () => {
    deleted = [];
    render(<DeletedPrompts />);
    await waitFor(() => expect(mockInvoke).toHaveBeenCalled());
    deleted = [gone];
    act(() => usePromptStore.setState({ prompts: [] }));
    expect(await screen.findByText('Recently deleted (1)')).toBeTruthy();
    expect(screen.getByText(/Writing · deleted .* · 2 earlier versions/)).toBeTruthy();
  });

  it('restores a prompt and reloads the library', async () => {
    render(<DeletedPrompts />);
    fireEvent.click(await screen.findByRole('button', { name: 'Restore', hidden: true }));
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('get_prompts'));
    expect(mockInvoke).toHaveBeenCalledWith('restore_deleted_prompt', { id: 'p1' });
    expect(screen.queryByText(/Recently deleted/)).toBeNull();
  });

  it('says why a restore was refused and keeps the prompt listed', async () => {
    refuse = 'This prompt is already in your library';
    render(<DeletedPrompts />);
    fireEvent.click(await screen.findByRole('button', { name: 'Restore', hidden: true }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(refuse));
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByText('Recently deleted (1)')).toBeTruthy();
  });

  it.each([['Delete permanently', 'p1'], ['Empty', null]])('%s asks first', async (name, id) => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<DeletedPrompts />);
    fireEvent.click(await screen.findByRole('button', { name, hidden: true }));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(mockInvoke).not.toHaveBeenCalledWith('purge_deleted_prompts', expect.anything());
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name, hidden: true }));
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('purge_deleted_prompts', { id }));
    confirm.mockRestore();
  });
});
