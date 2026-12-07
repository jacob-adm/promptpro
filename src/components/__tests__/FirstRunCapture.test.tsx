import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/tauri';
import { FirstRunCapture } from '../FirstRunCapture';

vi.mock('@tauri-apps/api/tauri', () => ({ invoke: vi.fn() }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const mockInvoke = vi.mocked(invoke);
const firstRun = { paused: true, ignoredApps: ['1Password'], minChars: 2, maxBytes: 100000, maxItems: 500, captureImages: false, sound: false, asked: false };

function withSettings(settings: typeof firstRun) {
  mockInvoke.mockImplementation(async (cmd: string) => (cmd === 'get_capture_settings' ? settings : undefined));
}

const saved = () => mockInvoke.mock.calls.find(([cmd]) => cmd === 'set_capture_settings')?.[1] as { settings: typeof firstRun } | undefined;

describe('FirstRunCapture', () => {
  beforeEach(() => { mockInvoke.mockReset(); });

  it('asks on a new install and says what is skipped and where it is stored', async () => {
    withSettings(firstRun);
    render(<FirstRunCapture />);
    expect(await screen.findByRole('dialog', { name: 'Keep what you copy?' })).toBeTruthy();
    expect(screen.getByText(/marks as private/)).toBeTruthy();
    expect(screen.getByText(/does not encrypt it/)).toBeTruthy();
  });

  it('turns capture on without pictures unless pictures are ticked', async () => {
    withSettings(firstRun);
    render(<FirstRunCapture />);
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on capture' }));
    await waitFor(() => expect(saved()).toBeTruthy());
    expect(saved()!.settings).toEqual({ ...firstRun, asked: true, paused: false, captureImages: false });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('turns pictures on too when ticked', async () => {
    withSettings(firstRun);
    render(<FirstRunCapture />);
    fireEvent.click(await screen.findByLabelText('Also keep pictures you copy'));
    fireEvent.click(screen.getByRole('button', { name: 'Turn on capture' }));
    await waitFor(() => expect(saved()!.settings).toMatchObject({ asked: true, paused: false, captureImages: true }));
  });

  it('leaves capture off on "Not now" and does not ask again', async () => {
    withSettings(firstRun);
    render(<FirstRunCapture />);
    fireEvent.click(await screen.findByLabelText('Also keep pictures you copy'));
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(saved()!.settings).toMatchObject({ asked: true, paused: true, captureImages: false }));
  });

  it('shows nothing once asked', async () => {
    withSettings({ ...firstRun, asked: true, paused: false });
    render(<FirstRunCapture />);
    await waitFor(() => expect(mockInvoke).toHaveBeenCalledWith('get_capture_settings'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
