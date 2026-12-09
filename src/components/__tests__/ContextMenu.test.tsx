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

  describe('managing contexts', () => {
    const test1 = { id: 't1', name: 'Test', userId: 'u' };
    let confirmAnswer = true;
    beforeEach(() => {
      confirmAnswer = true;
      vi.spyOn(window, 'confirm').mockImplementation(() => confirmAnswer);
      mockInvoke.mockImplementation(async (cmd: string, args?: unknown) => {
        const a = args as { name?: string; id?: string } | undefined;
        if (cmd === 'get_contexts') return [general, test1];
        if (cmd === 'rename_context') {
          if (a?.name?.toLowerCase() === 'default context') throw 'A context named "Default Context" already exists';
          return a?.name;
        }
        if (cmd === 'delete_context') return 2;
        throw new Error(`unexpected ${cmd}`);
      });
    });

    it('renames a context with the pencil, Enter saves', async () => {
      render(<ContextMenu onContextSelect={() => {}} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Rename Test' }));
      const input = screen.getByRole('textbox', { name: 'New name for Test' });
      fireEvent.change(input, { target: { value: 'Research' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      await screen.findByText('Research');
      expect(mockInvoke).toHaveBeenCalledWith('rename_context', { id: 't1', name: 'Research' });
    });

    it('keeps the old name and says why when the new one is taken', async () => {
      const { toast } = await import('sonner');
      render(<ContextMenu onContextSelect={() => {}} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Rename Test' }));
      const input = screen.getByRole('textbox', { name: 'New name for Test' });
      fireEvent.change(input, { target: { value: 'default context' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('A context named "Default Context" already exists'));
      expect(useContextStore.getState().contexts.map(c => c.name)).toEqual(['Default Context', 'Test']);
    });

    it('deletes a context only after asking, and selects Default Context if it was active', async () => {
      const onSelect = vi.fn();
      useContextStore.setState({ selectedContextId: 't1' });
      render(<ContextMenu selectedContextId="t1" onContextSelect={onSelect} />);
      confirmAnswer = false;
      fireEvent.click(await screen.findByRole('button', { name: 'Delete Test' }));
      await waitFor(() => expect(window.confirm).toHaveBeenCalled());
      expect(mockInvoke).not.toHaveBeenCalledWith('delete_context', expect.anything());

      confirmAnswer = true;
      fireEvent.click(screen.getByRole('button', { name: 'Delete Test' }));
      await waitFor(() => expect(screen.queryByText('Test')).toBeNull());
      expect(mockInvoke).toHaveBeenCalledWith('delete_context', { id: 't1' });
      expect(onSelect).toHaveBeenCalledWith('default');
    });

    it('offers no rename or delete for Default Context', async () => {
      render(<ContextMenu onContextSelect={() => {}} />);
      await screen.findByText('Test');
      expect(screen.queryByRole('button', { name: 'Rename Default Context' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Delete Default Context' })).toBeNull();
    });
  });
});
