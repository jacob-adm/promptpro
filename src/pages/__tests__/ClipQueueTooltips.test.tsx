import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ClipQueuePage } from '../ClipQueuePage';
import { useSecurityStore } from '../../state/securityStore';

vi.mock('@tauri-apps/api/tauri', () => ({ invoke: (cmd: string) => Promise.resolve(cmd === 'get_scratchpad' ? '' : []) }));
vi.mock('@tauri-apps/api/event', () => ({ listen: () => Promise.resolve(() => {}) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

/** Every button on the screen: none uses a native title, and each has a name a screen reader can say. */
function expectNamedButtonsWithoutTitles(where: string) {
  for (const b of screen.getAllByRole('button')) {
    expect(b.hasAttribute('title'), `${where}: native title on ${b.outerHTML.slice(0, 120)}`).toBe(false);
    const name = (b.getAttribute('aria-label') ?? b.textContent ?? '').trim();
    expect(name, `${where}: button without a name: ${b.outerHTML.slice(0, 160)}`).not.toBe('');
  }
}

describe('Clip Queue tooltips', () => {
  it('names every button and uses no native title, on each tab', () => {
    useSecurityStore.setState({
      clipQueue: ['first clip', 'second clip'],
      pinnedClips: ['a pinned clip'],
      removedQueue: [{ id: 'r1', text: 'removed clip', removedAt: '2026-12-09T10:00:00Z' }],
    });
    render(<ClipQueuePage />);
    expectNamedButtonsWithoutTitles('queue');
    for (const tab of [/^Pinned/, /Recycle Bin/, /Scratchpad/]) {
      fireEvent.click(screen.getAllByRole('button', { name: tab })[0]);
      expectNamedButtonsWithoutTitles(String(tab));
    }
  });

  it('shows the comma merge label without a stray character', () => {
    useSecurityStore.setState({ clipQueue: ['a', 'b'] });
    render(<ClipQueuePage />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Select clip' })[0]);
    expect(screen.getByRole('button', { name: 'Merge (,)' })).toBeInTheDocument();
  });
});
