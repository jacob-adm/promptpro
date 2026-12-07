import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { PromptEditor } from '../PromptEditor';
import { usePromptStore } from '../../state/promptStore';
import { useVersionStore } from '../../state/versionStore';

vi.mock('@tauri-apps/api/tauri', () => ({ invoke: vi.fn(async () => []) }));
vi.mock('../../utils/audioFeedback', () => ({ sound: { play: vi.fn() } }));

const textarea = () => document.getElementById('prompt-main-textarea') as HTMLTextAreaElement;
const ZWSP = String.fromCodePoint(0x200B);
const TAG_A = String.fromCodePoint(0xE0041);

describe('PromptEditor hidden characters', () => {
  beforeEach(() => {
    localStorage.clear();
    usePromptStore.setState({ prompts: [], selectedPrompt: null } as never);
    useVersionStore.setState({ versions: [], selectedVersion: null });
  });

  it('marks hidden characters in the prompt and removes them on request', () => {
    render(<PromptEditor />);
    expect(screen.queryByRole('status', { name: 'Hidden characters' })).toBeNull();

    fireEvent.change(textarea(), { target: { value: `Review${ZWSP} this${TAG_A}` } });
    const status = screen.getByRole('status', { name: 'Hidden characters' });
    expect(status.textContent).toContain('2 hidden characters');
    expect(screen.getByTestId('hidden-marked').textContent).toBe('Review⟦U+200B⟧ this⟦U+E0041⟧');

    fireEvent.click(screen.getByRole('button', { name: 'Remove them' }));
    expect(textarea().value).toBe('Review this');
    expect(screen.queryByRole('status', { name: 'Hidden characters' })).toBeNull();
  });

  it('leaves an emoji joined by a zero-width joiner alone', () => {
    render(<PromptEditor />);
    fireEvent.change(textarea(), { target: { value: `Team ${String.fromCodePoint(0x1F469, 0x200D, 0x1F4BB)}` } });
    expect(screen.queryByRole('status', { name: 'Hidden characters' })).toBeNull();
  });
});
