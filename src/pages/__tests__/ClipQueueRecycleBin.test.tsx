import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ClipQueuePage } from '../ClipQueuePage';
import { useSecurityStore } from '../../state/securityStore';

vi.mock('@tauri-apps/api/tauri', () => ({ invoke: () => Promise.resolve([]) }));
vi.mock('@tauri-apps/api/event', () => ({ listen: () => Promise.resolve(() => {}) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const clip = { id: 'r1', text: 'Old meeting link', removedAt: '2026-12-09T10:00:00Z' };

async function openRecycleBin() {
  useSecurityStore.setState({ removedQueue: [clip] });
  render(<ClipQueuePage />);
  fireEvent.click(screen.getByRole('button', { name: /Recycle Bin \(1\)/ }));
  return screen.findByRole('button', { name: 'Delete forever' });
}

const removedIds = () => useSecurityStore.getState().removedQueue.map(r => r.id);

describe('Recycle Bin: delete forever asks first', () => {
  let answer = false;
  beforeEach(() => {
    vi.spyOn(window, 'confirm').mockImplementation(() => answer);
  });
  afterEach(() => vi.restoreAllMocks());

  it('keeps the clip when the confirmation is cancelled', async () => {
    answer = false;
    fireEvent.click(await openRecycleBin());
    await waitFor(() => expect(window.confirm).toHaveBeenCalledWith('Delete this clip for good? It cannot be restored.'));
    expect(removedIds()).toEqual(['r1']);
  });

  it('deletes the clip when the confirmation is accepted', async () => {
    answer = true;
    fireEvent.click(await openRecycleBin());
    await waitFor(() => expect(removedIds()).toEqual([]));
  });
});
