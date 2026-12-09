import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/tauri';
import { PromptList } from '../PromptList';
import { usePromptStore } from '../../state/promptStore';

vi.mock('@tauri-apps/api/tauri', () => ({ invoke: vi.fn() }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock('../../utils/clipboard', () => ({ copyText: vi.fn() }));
vi.mock('../../utils/audioFeedback', () => ({ sound: { play: vi.fn() } }));

const at = '2026-01-01T00:00:00Z';
const base = { user_id: 'u', context_id: 'default', created_at: at, updated_at: at, last_used: null };
const PROMPTS = [
  { ...base, id: 'p1', text: 'Send it [AUTOSUBMIT] [MIMIC=fast]', category: 'General', is_favorite: false },
  { ...base, id: 'p2', text: 'Starred', category: 'General', is_favorite: true },
  { ...base, id: 'p3', text: 'Pinned one', category: 'Pinned', is_favorite: true },
];

async function renderList() {
  vi.mocked(invoke).mockImplementation(async (cmd: string) => (cmd === 'get_prompts' ? PROMPTS : []));
  usePromptStore.setState({ prompts: PROMPTS } as never);
  render(<PromptList onPromptSelect={() => {}} onCreateNew={() => {}} />);
  await screen.findByText('Starred');
}

describe('Prompt list tooltips', () => {
  it('uses no native title, and every button has a name a screen reader can say', async () => {
    await renderList();
    expect(document.querySelectorAll('[title]').length).toBe(0);
    for (const b of screen.getAllByRole('button')) {
      const name = (b.getAttribute('aria-label') ?? b.textContent ?? '').trim();
      expect(name, `button without a name: ${b.outerHTML.slice(0, 160)}`).not.toBe('');
    }
  });

  it('names the icon buttons by what they do, keeping the three favorite states', async () => {
    await renderList();
    expect(screen.getByRole('button', { name: 'Add, rename or remove categories' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Move this prompt to another category' })).toHaveLength(3);
    expect(screen.getAllByRole('button', { name: 'Delete this prompt' })).toHaveLength(3);
    expect(screen.getAllByRole('button', { name: 'Favorite' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Remove favorite' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Remove favorite and unpin' })).toHaveLength(1);
  });

  it('explains a copy button on keyboard focus and hides it on Esc', async () => {
    await renderList();
    const copy = screen.getAllByRole('button', { name: 'Copy, filled in' })[0];
    act(() => { fireEvent.keyDown(window, { key: 'Tab' }); copy.focus(); });
    const tip = await screen.findByRole('tooltip');
    expect(tip).toHaveTextContent('Copy with every token filled in');
    expect(copy.getAttribute('aria-describedby')).toBe(tip.id);
    act(() => { fireEvent.keyDown(window, { key: 'Escape' }); });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});
