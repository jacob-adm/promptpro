import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { InspectorPage } from '../InspectorPage';
import { DeckWindow } from '../../deck/DeckWindow';

vi.mock('@tauri-apps/api/tauri', () => ({ invoke: () => Promise.resolve([]) }));
vi.mock('@tauri-apps/api/event', () => ({ listen: () => Promise.resolve(() => {}) }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

afterEach(() => vi.useRealTimers());

describe('Inspector page, Deck and header tooltips', () => {
  it('explains Undo on keyboard focus, with no native title', () => {
    render(<InspectorPage />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Text to inspect' }), { target: { value: 'a  b' } });
    fireEvent.click(screen.getByRole('button', { name: /Clean Spaces/ }));
    const undo = screen.getByRole('button', { name: /Undo \(1\)/ });
    expect(undo.hasAttribute('title')).toBe(false);
    act(() => { fireEvent.keyDown(window, { key: 'Tab' }); undo.focus(); });
    expect(screen.getByRole('tooltip')).toHaveTextContent('Undo the last change');
  });

  it('says what the Deck drag strip does when the pointer rests on it', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    render(<DeckWindow />);
    vi.advanceTimersByTime(1000); // past the warm window left by any earlier tooltip
    const strip = screen.getByTestId('deck-drag-handle');
    expect(strip.hasAttribute('title')).toBe(false);
    act(() => { fireEvent.mouseEnter(strip); vi.advanceTimersByTime(700); });
    expect(screen.getByRole('tooltip')).toHaveTextContent('Drag to move the Deck');
  });

  it('header: the palette and theme buttons use Tooltips, and the theme button keeps its name', () => {
    const app = readFileSync(resolve(__dirname, '../../App.tsx'), 'utf8');
    expect(app).toContain('<Tooltip content="Open the Command Deck to find any prompt (Cmd+K)">');
    expect(app).toContain('<Tooltip content={`Switch between light and dark (now: ${mode})`}>');
    expect(app).toContain('aria-label="Toggle color scheme"');
  });
});
