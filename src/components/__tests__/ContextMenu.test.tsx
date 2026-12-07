import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/tauri';
import { ContextMenu } from '../ContextMenu';
import { useContextStore } from '../../state/contextStore';

vi.mock('@tauri-apps/api/tauri', () => ({ invoke: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../utils/audioFeedback', () => ({ sound: { play: vi.fn() } }));

const mockInvoke = vi.mocked(invoke);
const general = { id: 'default', name: 'Default Context', userId: 'u' };
const client = { id: 'c1', name: 'Client work', userId: 'u' };

describe('ContextMenu', () => {
  beforeEach(() => {
    useContextStore.setState({ contexts: [], selectedContextId: undefined, isLoading: false, error: null });
    mockInvoke.mockReset();
    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'get_contexts') return [general];
      if (cmd === 'create_context') return client;
      throw new Error(`unexpected ${cmd}`);
    });
  });

  it('adds a new context to the list the prompt editor reads', async () => {
    render(<ContextMenu onContextSelect={() => {}} />);
    fireEvent.change(await screen.findByPlaceholderText('New workspace context...'), { target: { value: 'Client work' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await screen.findByText('Client work');
    expect(useContextStore.getState().contexts.map(c => c.name)).toEqual(['Default Context', 'Client work']);
  });

  it('shows the contexts held in the shared list', async () => {
    render(<ContextMenu onContextSelect={() => {}} />);
    await waitFor(() => expect(screen.getByText('Default Context')).toBeTruthy());
  });
});
