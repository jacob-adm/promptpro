import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/tauri';
import { Comparisons } from '../Comparisons';

vi.mock('@tauri-apps/api/tauri', () => ({ invoke: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const mockInvoke = vi.mocked(invoke);
const round = (input: string, chosen: string | null, topBy: string | null = null) =>
  ({ input, top: `${input} on top <b>x</b>`, below: `${input} below`, chosen, topBy });

describe('Comparisons', () => {
  let rounds: ReturnType<typeof round>[];
  let outcome: unknown;
  beforeEach(() => {
    rounds = [round('one', '1'), round('two', null)];
    outcome = null;
    mockInvoke.mockReset();
    mockInvoke.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === 'get_comparisons') {
        return [{ id: 'c1', createdAt: '2026-12-22T12:00:00Z', model: 'ollama:tiny', prompts: ['Left', 'Right'], rounds, outcome }];
      }
      if (cmd === 'choose_comparison_answer') {
        expect(args).toEqual({ id: 'c1', round: 1, choice: '2' });
        rounds = [round('one', '1', 'B'), round('two', '2', 'A')];
        outcome = { picked: [0, 2], same: 0, conclusion: 'No clear winner.' };
      }
    });
  });

  it('opens at the first input without a pick and names no prompt beside an answer', async () => {
    render(<Comparisons />);
    fireEvent.click(await screen.findByText('Left or Right'));
    expect(screen.getByText('Input 2 of 2: two')).toBeInTheDocument();
    expect(screen.getByText('two on top <b>x</b>')).toBeInTheDocument();
    expect(screen.queryByText(/Prompt [AB]/)).toBeNull();
  });

  it('shows the result and who wrote what after the last pick, and offers no more picks', async () => {
    render(<Comparisons />);
    fireEvent.click(await screen.findByText('Left or Right'));
    fireEvent.click(screen.getByText('Answer 2 is better'));
    expect(await screen.findByText('No clear winner.')).toBeInTheDocument();
    expect(screen.getByText('Prompt B, picked 2 of 2: Right')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Prompt B' })).toHaveTextContent('one on top');
    expect(screen.queryByText('Answer 2 is better')).toBeNull();
  });

  it('asks before it deletes', async () => {
    render(<Comparisons />);
    fireEvent.click(await screen.findByText('Left or Right'));
    fireEvent.click(screen.getByText('Delete comparison'));
    expect(mockInvoke).not.toHaveBeenCalledWith('delete_comparison', expect.anything());
    fireEvent.click(screen.getByText('Yes, delete'));
    expect(mockInvoke).toHaveBeenCalledWith('delete_comparison', { id: 'c1' });
  });
});
