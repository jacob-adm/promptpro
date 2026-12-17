import { Profiler } from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/tauri';
import { PromptEditor } from '../PromptEditor';
import { usePromptStore } from '../../state/promptStore';
import { useVersionStore } from '../../state/versionStore';

vi.mock('@tauri-apps/api/tauri', () => ({ invoke: vi.fn() }));
vi.mock('../../utils/audioFeedback', () => ({ sound: { play: vi.fn() } }));

// Stands in for the backend: fills each {{blank}} with its test value, as the real engine does.
const fill = (text: string, variables: Record<string, string>) =>
  text.replace(/\{\{(\w+)\}\}/g, (all, name) => variables[name] || all);

// An editor that renders without end never shows a preview, and would hang the run: stop it with an error instead.
const renderEditor = () => {
  let renders = 0;
  const count = () => { if (++renders > 300) throw new Error('the editor kept rendering: over 300 renders'); };
  return render(<Profiler id="editor" onRender={count}><PromptEditor /></Profiler>);
};

const textarea = () => document.getElementById('prompt-main-textarea') as HTMLTextAreaElement;
const pasted = () => screen.getByText('What will be pasted').closest('div')!.parentElement!.querySelector('pre')!;

describe('PromptEditor Live Preview', () => {
  beforeEach(() => {
    localStorage.clear();
    usePromptStore.setState({ prompts: [], selectedPrompt: null } as never);
    useVersionStore.setState({ versions: [], selectedVersion: null });
    vi.mocked(invoke).mockReset();
    vi.mocked(invoke).mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'preview_template') {
        return { text: fill(String(args?.text), args?.variables as Record<string, string>), sampleClipboard: false, sampleSelection: false };
      }
      return [];
    });
  });

  it('shows what will be pasted for a prompt with a blank, and uses the test value typed for it', async () => {
    renderEditor();
    fireEvent.change(textarea(), { target: { value: 'Write to {{name}} today.' } });
    fireEvent.click(screen.getByRole('button', { name: /Live Preview/ }));

    await screen.findByText('Write to {{name}} today.', { selector: 'pre' }, { timeout: 2000 });

    fireEvent.change(screen.getByPlaceholderText('Value for name...'), { target: { value: 'Sam' } });
    await screen.findByText('Write to Sam today.', { selector: 'pre' }, { timeout: 2000 });
    expect(pasted().textContent).toBe('Write to Sam today.');
  });

  it('shows what will be pasted for a prompt with no blanks', async () => {
    renderEditor();
    fireEvent.change(textarea(), { target: { value: 'Explain this error.' } });
    fireEvent.click(screen.getByRole('button', { name: /Live Preview/ }));
    await screen.findByText('Explain this error.', { selector: 'pre' }, { timeout: 2000 });
  });
});
