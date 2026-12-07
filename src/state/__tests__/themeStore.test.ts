import { describe, it, expect } from 'vitest';
import { useThemeStore } from '../themeStore';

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
