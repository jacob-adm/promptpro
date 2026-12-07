import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { InboxPage } from '../InboxPage';

// Each call to the app is held until the test answers it, so the answers can arrive in any order.
type Call = { cmd: string; args: Record<string, unknown>; answer: (value: unknown) => void };
const calls: Call[] = [];
vi.mock('@tauri-apps/api/tauri', () => ({
  invoke: (cmd: string, args: Record<string, unknown> = {}) =>
    new Promise(resolve => calls.push({ cmd, args, answer: resolve })),
}));
vi.mock('@tauri-apps/api/event', () => ({ listen: () => Promise.resolve(() => {}) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const item = { id: 'c1', text: 'Meeting link to throw away', sourceApp: 'Notes', createdAt: '2026-11-26T10:00:00Z',
  lastSeen: '2026-11-26T10:00:00Z', deletedAt: null, image: null };

/** Answers the oldest unanswered call to `cmd` (and, for the Inbox list, the asked-for tab). */
async function answer(cmd: string, value: unknown, trash?: boolean) {
  const i = calls.findIndex(c => c.cmd === cmd && (trash === undefined || c.args.trash === trash));
  expect(i, `no pending ${cmd}${trash === undefined ? '' : ` (trash: ${trash})`}`).toBeGreaterThanOrEqual(0);
  const [call] = calls.splice(i, 1);
  await act(async () => { call.answer(value); });
}

describe('InboxPage', () => {
  it('lists the trash when Trash is chosen while a delete is still finishing', async () => {
    render(<InboxPage />);
    await answer('get_capture_settings', { paused: false, ignoredApps: [] });
    await answer('get_inbox', [item], false);
    await screen.findByText(item.text);

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Trash' }));
    // The delete finishes, then the trash list answers, then anything else still in flight.
    await answer('delete_inbox_item', null);
    await answer('get_inbox', [{ ...item, deletedAt: '2026-11-26T10:01:00Z' }], true);
    while (calls.some(c => c.cmd === 'get_inbox')) {
      const c = calls.find(c => c.cmd === 'get_inbox')!;
      await answer('get_inbox', c.args.trash ? [{ ...item, deletedAt: '2026-11-26T10:01:00Z' }] : [], c.args.trash as boolean);
    }

    expect(screen.getByRole('tab', { name: 'Trash' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByText('Trash is empty.')).toBeNull();
    expect(screen.getByText(item.text)).toBeInTheDocument();
  });
});
