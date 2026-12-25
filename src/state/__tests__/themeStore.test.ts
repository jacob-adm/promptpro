import { afterEach, describe, it, expect, vi } from 'vitest';
import { shareTheme, useThemeStore } from '../themeStore';

let library: string | null = null;
vi.mock('@tauri-apps/api/tauri', () => ({
  invoke: async (cmd: string, args?: { theme: string }) => {
    if (cmd === 'set_theme') library = args!.theme;
    return cmd === 'get_theme' ? library : undefined;
  },
}));

describe('the theme shared with the browser extension', () => {
  const start = (mine: string | null, last: string | null, shared: string | null) => {
    localStorage.clear();
    if (mine) localStorage.setItem('promptpro-theme', mine);
    if (last) localStorage.setItem('promptpro-theme-shared', last);
    library = shared;
  };
  afterEach(() => start(null, null, null));

  it('takes a theme chosen in the extension', async () => {
    start('dark', 'dark', 'light');
    expect(await shareTheme()).toBe('light');
    expect(library).toBe('light');
  });
  it('gives the library the theme chosen here before themes were shared', async () => {
    start('light', null, null);
    expect(await shareTheme()).toBe('light');
    expect(library).toBe('light');
  });
  it('sends a choice made while the library was away', async () => {
    start('light', 'dark', 'dark');
    expect(await shareTheme()).toBe('light');
    expect(library).toBe('light');
  });
  it('writes nothing while nobody has chosen', async () => {
    start(null, null, null);
    expect(await shareTheme()).toBe('system');
    expect(library).toBeNull();
  });
  it('puts a click before a change made elsewhere', async () => {
    start('dark', 'dark', 'light');
    expect(await shareTheme('dark')).toBe('dark');
    expect(library).toBe('dark');
  });
  it('shows a theme chosen in the extension when the window is focused', async () => {
    useThemeStore.getState().setMode('dark');
    await vi.waitFor(() => expect(library).toBe('dark'));
    library = 'light';
    window.dispatchEvent(new Event('focus'));
    await vi.waitFor(() => expect(useThemeStore.getState().mode).toBe('light'));
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });
});

describe('Theme Store & Bleeding-Edge Dark Mode Engine', () => {
  it('manages theme mode transitions (light, dark, system)', () => {
    const store = useThemeStore.getState();

    store.setMode('dark');
    expect(useThemeStore.getState().mode).toBe('dark');
    expect(useThemeStore.getState().isDark).toBe(true);

    store.setMode('light');
    expect(useThemeStore.getState().mode).toBe('light');
    expect(useThemeStore.getState().isDark).toBe(false);

    store.toggleTheme();
    expect(useThemeStore.getState().mode).toBe('dark');
    expect(useThemeStore.getState().isDark).toBe(true);
  });

  it('follows a theme another window saves, on its storage event or on focus', () => {
    useThemeStore.getState().setMode('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    // The main window saves light; this window (the Deck) hears it through a storage event.
    localStorage.setItem('promptpro-theme', 'light');
    window.dispatchEvent(new StorageEvent('storage', { key: 'promptpro-theme', newValue: 'light' }));
    expect(useThemeStore.getState().mode).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    // No storage event reached it: it catches up when it is shown and focused.
    localStorage.setItem('promptpro-theme', 'dark');
    window.dispatchEvent(new Event('focus'));
    expect(useThemeStore.getState().mode).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });
});
