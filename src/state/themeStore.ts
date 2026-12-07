import { create } from 'zustand';

export type ThemeMode = 'system' | 'dark' | 'light';

interface ThemeState {
  mode: ThemeMode;
  isDark: boolean;
  setMode: (mode: ThemeMode) => void;
  toggleTheme: () => void;
}

function getInitialMode(): ThemeMode {
  try {
    const saved = localStorage.getItem('promptpro-theme') as ThemeMode;
    if (saved === 'dark' || saved === 'light' || saved === 'system') {
      return saved;
    }
  } catch { /* best-effort: non-fatal */ }
  return 'system';
}

function resolveIsDark(mode: ThemeMode): boolean {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  );
}

function applyTheme(isDark: boolean, mode: ThemeMode) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (isDark) {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }

  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute('content', mode === 'system' ? 'light dark' : mode);
  }
}

export const useThemeStore = create<ThemeState>((set, get) => {
  const initialMode = getInitialMode();
  const initialIsDark = resolveIsDark(initialMode);
  applyTheme(initialIsDark, initialMode);

  // Each window (the main window and the Command Deck) has its own copy of this store. The Deck window
  // is created once and then hidden and shown, so it re-reads the saved theme when another window
  // changes it, and whenever it is shown or focused.
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    const sync = () => {
      const mode = getInitialMode();
      const isDark = resolveIsDark(mode);
      if (mode !== get()?.mode || isDark !== get()?.isDark) {
        applyTheme(isDark, mode);
        set({ mode, isDark });
      }
    };
    window.addEventListener('storage', (e) => { if (e.key === 'promptpro-theme') sync(); });
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); });
  }

  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    if (media && typeof media.addEventListener === 'function') {
      media.addEventListener('change', (e) => {
        const currentMode = get().mode;
        if (currentMode === 'system') {
          const nextDark = e.matches;
          applyTheme(nextDark, 'system');
          set({ isDark: nextDark });
        }
      });
    }
  }

  return {
    mode: initialMode,
    isDark: initialIsDark,
    setMode: (mode: ThemeMode) => {
      try {
        localStorage.setItem('promptpro-theme', mode);
      } catch { /* best-effort: non-fatal */ }
      const isDark = resolveIsDark(mode);
      applyTheme(isDark, mode);
      set({ mode, isDark });
    },
    toggleTheme: () => {
      const current = get().isDark;
      const nextMode: ThemeMode = current ? 'light' : 'dark';
      get().setMode(nextMode);
    }
  };
});
