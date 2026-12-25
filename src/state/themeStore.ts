import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/tauri';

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

const SHARED = 'promptpro-theme-shared'; // the theme the library held last time
const LOOK_MS = 3000;

/**
 * The theme is one setting in the library, shared with the browser extension. A change made elsewhere wins; a choice
 * the library does not have yet is written to it. Returns the theme to use.
 */
export async function shareTheme(chosen?: ThemeMode): Promise<ThemeMode> {
  const shared = await invoke<ThemeMode | null>('get_theme');
  const theme = chosen ?? (shared && shared !== localStorage.getItem(SHARED) ? shared : getInitialMode());
  if (theme !== (shared ?? 'system')) await invoke('set_theme', { theme });
  localStorage.setItem(SHARED, theme);
  return theme;
}

export const useThemeStore = create<ThemeState>((set, get) => {
  const show = (mode: ThemeMode) => {
    try {
      localStorage.setItem('promptpro-theme', mode);
    } catch { /* best-effort: non-fatal */ }
    const isDark = resolveIsDark(mode);
    applyTheme(isDark, mode);
    set({ mode, isDark });
  };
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

  if (typeof window !== 'undefined') {
    let looking = false;
    const look = async () => {
      if (looking || document.visibilityState !== 'visible') return;
      looking = true;
      const before = getInitialMode();
      try {
        const theme = await shareTheme();
        // A click made meanwhile is newer than this answer.
        if (theme !== before && getInitialMode() === before) show(theme);
      } catch { /* the library is away: this window keeps its theme */ }
      looking = false;
    };
    void look();
    window.addEventListener('focus', look);
    window.setInterval(look, LOOK_MS);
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
      show(mode);
      shareTheme(mode).catch(() => { /* written the next time the library answers */ });
    },
    toggleTheme: () => {
      const current = get().isDark;
      const nextMode: ThemeMode = current ? 'light' : 'dark';
      get().setMode(nextMode);
    }
  };
});
