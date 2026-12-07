import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/tauri';
import { VersionHistory } from '../VersionHistory';
import { useVersionStore } from '../../state/versionStore';

vi.mock('@tauri-apps/api/tauri', () => ({ invoke: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const mockInvoke = vi.mocked(invoke);
const v = (n: number, content: string, notes: string | null) => ({
  id: `v${n}`, prompt_id: 'p1', version_number: n, content, notes, timestamp: '2026-11-19T10:00:00Z',
});

describe('VersionHistory', () => {
  beforeEach(() => {
    useVersionStore.setState({ versions: [] });
    mockInvoke.mockReset();
  });

  it('lists the checkpoints the backend returns, with number and note', async () => {
    mockInvoke.mockResolvedValue([v(2, 'second text', null), v(1, 'first text', 'first draft')]);
    render(<VersionHistory promptId="p1" onRestore={() => {}} />);
    expect(await screen.findByText('History (2)')).toBeTruthy();
    expect(screen.getByText(/v1 · .* · first draft/)).toBeTruthy();
    expect(screen.getByText('first text')).toBeTruthy();
    expect(mockInvoke).toHaveBeenCalledWith('get_prompt_versions', { promptId: 'p1' });
  });

  it('restores a checkpoint into the editor', async () => {
    mockInvoke.mockResolvedValue([v(1, 'first text', 'first draft')]);
    const onRestore = vi.fn();
    render(<VersionHistory promptId="p1" onRestore={onRestore} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));
    expect(onRestore).toHaveBeenCalledWith('first text', 1);
  });
});

describe('versionStore.createVersion', () => {
  it('sends the checkpoint note and puts the new version first', async () => {
    useVersionStore.setState({ versions: [v(1, 'old', null)] });
    mockInvoke.mockResolvedValue(v(2, 'new', 'tightened wording'));
    const made = await useVersionStore.getState().createVersion('p1', 'new', ' tightened wording ');
    expect(mockInvoke).toHaveBeenCalledWith('create_prompt_version', { input: { promptId: 'p1', content: 'new', notes: 'tightened wording' } });
    expect(made.version_number).toBe(2);
    expect(useVersionStore.getState().versions.map(x => x.version_number)).toEqual([2, 1]);
  });

  it('throws when the backend refuses, so the editor does not claim success', async () => {
    mockInvoke.mockRejectedValue(new Error('db locked'));
    await expect(useVersionStore.getState().createVersion('p1', 'x')).rejects.toThrow('db locked');
  });
});
