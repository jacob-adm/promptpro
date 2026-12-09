import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { TextInspectorModal } from '../TextInspectorModal';

vi.mock('@tauri-apps/api/tauri', () => ({ invoke: () => Promise.resolve([]) }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

describe('Text Inspector tooltips', () => {
  it('uses no native title, and every button has a name a screen reader can say', () => {
    render(<TextInspectorModal isOpen onClose={() => {}} initialText="Hello  world" />);
    expect(document.querySelectorAll('[title]').length).toBe(0);
    for (const b of screen.getAllByRole('button')) {
      const name = (b.getAttribute('aria-label') ?? b.textContent ?? '').trim();
      expect(name, `button without a name: ${b.outerHTML.slice(0, 160)}`).not.toBe('');
    }
    expect(screen.getByRole('button', { name: 'Close the Inspector' })).toBeInTheDocument();
  });

  it('explains a transform on keyboard focus, and Esc hides the tooltip', () => {
    render(<TextInspectorModal isOpen onClose={() => {}} initialText="Hello  world" />);
    const clean = screen.getByRole('button', { name: /Clean Spaces/ });
    act(() => { fireEvent.keyDown(window, { key: 'Tab' }); clean.focus(); });
    const tip = screen.getByRole('tooltip');
    expect(tip).toHaveTextContent('Collapse extra spaces and blank lines');
    expect(clean.getAttribute('aria-describedby')).toBe(tip.id);
    act(() => { fireEvent.keyDown(window, { key: 'Escape' }); });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});
