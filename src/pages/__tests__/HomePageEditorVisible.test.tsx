import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HomePage } from '../HomePage';

vi.mock('../../components/ContextMenu', () => ({ ContextMenu: () => null }));
vi.mock('../../components/PromptEditor', () => ({ PromptEditor: () => null }));
vi.mock('../../utils/audioFeedback', () => ({ sound: { play: vi.fn() } }));
vi.mock('../../components/PromptList', () => ({
  PromptList: (p: { onPromptSelect: (id: string) => void; onCreateNew: () => void }) => (
    <>
      <button onClick={() => p.onPromptSelect('p-1')}>open p-1</button>
      <button onClick={() => p.onCreateNew()}>new</button>
    </>
  ),
}));

/** Pretends the window is `wide` (side by side) or narrow (editor below the list). */
function windowIs(wide: boolean) {
  window.matchMedia = ((q: string) => ({ matches: wide && q.includes('min-width'), media: q })) as unknown as typeof window.matchMedia;
}

let scrolled: Element[] = [];
beforeEach(() => {
  scrolled = [];
  Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this); };
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { cb(0); return 0; });
});
afterEach(() => vi.restoreAllMocks());

describe('Prompts page: the editor is in view', () => {
  it('opens the window wide enough for the list and editor side by side', () => {
    const conf = JSON.parse(readFileSync(resolve(__dirname, '../../../src-tauri/tauri.conf.json'), 'utf8'));
    const main = conf.tauri.windows[0];
    expect(main.width).toBeGreaterThanOrEqual(1024); // the lg breakpoint in HomePage.tsx
    expect(main.center).toBe(true);
  });

  it('scrolls the editor into view on a narrow window when a prompt opens or New is clicked', () => {
    windowIs(false);
    render(<MemoryRouter><HomePage /></MemoryRouter>);
    const editor = screen.getByTestId('editor-column');
    fireEvent.click(screen.getByText('open p-1'));
    fireEvent.click(screen.getByText('new'));
    expect(scrolled).toEqual([editor, editor]);
  });

  it('does not scroll on a wide window, where the editor is already beside the list', () => {
    windowIs(true);
    render(<MemoryRouter><HomePage /></MemoryRouter>);
    fireEvent.click(screen.getByText('open p-1'));
    expect(scrolled).toEqual([]);
  });
});
