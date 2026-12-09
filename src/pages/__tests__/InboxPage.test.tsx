import { beforeEach, describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { InboxPage } from '../InboxPage';

// Each call to the app is held until the test answers it, so the answers can arrive in any order.
type Call = { cmd: string; args: Record<string, unknown>; answer: (value: unknown) => void };
const calls: Call[] = [];
vi.mock('@tauri-apps/api/tauri', () => ({
  invoke: (cmd: string, args: Record<string, unknown> = {}) =>
    new Promise(resolve => calls.push({ cmd, args, answer: resolve })),
}));
const listeners = new Map<string, Set<() => void>>();
vi.mock('@tauri-apps/api/event', () => ({
  listen: (event: string, handler: () => void) => {
    const handlers = listeners.get(event) ?? new Set();
    listeners.set(event, handlers.add(handler));
    return Promise.resolve(() => { handlers.delete(handler); });
  },
}));
const emit = (event: string) => act(async () => { listeners.get(event)?.forEach(h => h()); });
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

const on = { paused: false, ignoredApps: ['1Password'], minChars: 2, maxBytes: 100000, maxItems: 500, captureImages: true, sound: false, asked: true };
const paused = { ...on, paused: true };

/** Opens the Inbox with capture on. */
async function openInbox() {
  render(<InboxPage />);
  await answer('get_capture_settings', on);
  await answer('get_inbox', []);
  expect(screen.getByRole('status')).toHaveTextContent('Capturing');
}

describe('InboxPage', () => {
  beforeEach(() => { calls.length = 0; listeners.clear(); });

  it('shows that capture was paused from the tray', async () => {
    await openInbox();
    await emit('inbox://changed');
    await answer('get_capture_settings', paused);
    expect(screen.getByRole('status')).toHaveTextContent('Capture paused');
    expect(screen.getByRole('button', { name: 'Resume capture' })).toBeInTheDocument();
  });

  it.each([
    ['Save filters', () => fireEvent.click(screen.getByText('Save filters')), { ignoredApps: ['1Password'] }],
    ['the pictures box', () => fireEvent.click(screen.getByLabelText(/Capture copied pictures/)), { captureImages: false }],
    ['the sound box', () => fireEvent.click(screen.getByLabelText(/Play a quiet sound/)), { sound: true }],
  ])('%s leaves capture paused when it was paused elsewhere and the page has not heard', async (_name, change, saved) => {
    await openInbox();
    change();
    // The stored settings are paused, although the page still shows "Capturing".
    await answer('get_capture_settings', paused);
    expect(calls.find(c => c.cmd === 'set_capture_settings')?.args.settings).toEqual({ ...paused, ...saved });
    await answer('set_capture_settings', null);
    await answer('get_capture_settings', { ...paused, ...saved });
    expect(screen.getByRole('status')).toHaveTextContent('Capture paused');
  });

  it('keeps ignored apps being typed when the settings change elsewhere', async () => {
    await openInbox();
    fireEvent.change(screen.getByLabelText(/Ignored apps/), { target: { value: '1Password\nSignal' } });
    await emit('inbox://changed');
    await answer('get_capture_settings', paused);
    expect(screen.getByLabelText(/Ignored apps/)).toHaveValue('1Password\nSignal');
  });

  it('does not let an older answer replace a newer capture state', async () => {
    await openInbox();
    await emit('inbox://changed');
    await emit('inbox://changed');
    const [older, newer] = calls.filter(c => c.cmd === 'get_capture_settings');
    expect(newer, 'a read of the settings for each change').toBeDefined();
    await act(async () => { newer.answer(paused); });
    await act(async () => { older.answer(on); });
    expect(screen.getByRole('status')).toHaveTextContent('Capture paused');
  });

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
