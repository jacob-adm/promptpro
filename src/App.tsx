import { useState, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, NavLink, useNavigate } from 'react-router-dom';
import { Toaster, toast } from 'sonner';
import { listen } from '@tauri-apps/api/event';
import { HomePage } from './pages/HomePage';
import { Tooltip } from './components/Tooltip';
import { ClipQueuePage } from './pages/ClipQueuePage';
import { SettingsPage, describeHidden } from './pages/SettingsPage';
import { usePromptStore } from './state/promptStore';
import { useContextStore } from './state/contextStore';
import { useLibraryStore } from './state/libraryStore';
import { inPasteOrder, useSecurityStore } from './state/securityStore';
import { invoke } from '@tauri-apps/api/tauri';
import { sound } from './utils/audioFeedback';
import { InboxPage } from './pages/InboxPage';
import { InspectorPage } from './pages/InspectorPage';
import { SecurityAuditPage } from './pages/SecurityAuditPage';
import { LibraryPage } from './pages/LibraryPage';
import { ExperimentsPage } from './pages/ExperimentsPage';
import { CommandDeckOmnibar } from './components/CommandDeckOmnibar';
import { FirstRunCapture } from './components/FirstRunCapture';
import { DesktopNav, MobileNav } from './components/MainNav';
import { useThemeStore } from './state/themeStore';

function AppContent() {
  const { mode, isDark, toggleTheme } = useThemeStore();
  const [omnibarOpen, setOmnibarOpen] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Cmd+K or Ctrl+K
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOmnibarOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // "New Prompt" (Dock, menu, `promptpro --new-prompt`): show the editor with a blank prompt.
  // The backend keeps the request until it is taken, so it also works when this page was
  // still loading when the request came (a cold start, or after the window was closed).
  useEffect(() => {
    const take = () => invoke<boolean>('take_new_prompt_request')
      .then(pending => { if (pending) navigate('/', { state: { newPrompt: Date.now() } }); })
      .catch(() => {});
    take();
    const unlisten = listen('app://new-prompt', take);
    return () => { unlisten.then(f => f()); };
  }, [navigate]);

  // Optional capture cue; the backend says whether the user turned it on.
  useEffect(() => {
    const unlisten = listen<boolean>('inbox://captured', e => { if (e.payload) sound.play('pop'); });
    return () => { unlisten.then(f => f()); };
  }, []);

  // The Deck, hotkeys and the tray insert from the backend, so it gets each change of the clip queue
  // and says which clips a prompt used. It also keeps the queue while this window is closed, and hands over
  // the clips its hotkey was pressed for.
  useEffect(() => {
    const send = () => {
      const { clipQueue, queueMode } = useSecurityStore.getState();
      invoke('set_clip_queue', { clips: inPasteOrder(clipQueue, queueMode) }).catch(e => toast.error(`Prompts cannot use the clip queue: ${e}`));
    };
    let live = true;
    let unsubscribe = () => {};
    const ready = invoke<string[]>('get_clip_queue')
      .then(saved => useSecurityStore.getState().restoreQueue(saved ?? []))
      .catch(() => {})
      .then(() => {
        if (!live) return;
        send();
        unsubscribe = useSecurityStore.subscribe((now, before) => {
          if (now.clipQueue !== before.clipQueue || now.queueMode !== before.queueMode) send();
        });
      });
    const add = async () => {
      await ready;
      for (const clip of await invoke<string[]>('take_clips_to_add') ?? []) {
        const { added, message } = await useSecurityStore.getState().addFromHotkey(clip);
        if (added) sound.play('pop');
        (added ? toast.success : toast.error)(message);
        invoke('show_notice', { body: message }).catch(() => {});
      }
    };
    const adding = listen('clips://add', add);
    adding.then(add).catch(() => {});
    const used = listen<string[]>('clips://used', e => useSecurityStore.getState().takeUsedClips(e.payload));
    return () => { live = false; unsubscribe(); used.then(f => f()); adding.then(f => f()); };
  }, []);

  // Prompt files edited outside the app: reload, and report sync problems once each.
  useEffect(() => {
    const changed = listen('prompts://changed', () => usePromptStore.getState().fetchPrompts());
    const failed = listen<string>('files://failed', e => toast.error(`Prompt files: ${e.payload}`, { duration: 10000 }));
    const hidden = listen<string[]>('files://hidden', e => toast(`Prompt files: ${describeHidden(e.payload)}`, { duration: 10000 }));
    return () => { changed.then(f => f()); failed.then(f => f()); hidden.then(f => f()); };
  }, []);

  // The command line, an agent or the browser extension changed the library while the app is open: show it.
  // Focus reloads too, in case a change was missed.
  useEffect(() => {
    const refresh = () => {
      usePromptStore.getState().refreshPrompts();
      useContextStore.getState().refreshContexts();
      useLibraryStore.getState().refreshLibraries();
      useSecurityStore.getState().refreshPins();
    };
    const outside = listen('library://changed', refresh);
    window.addEventListener('focus', refresh);
    return () => { outside.then(f => f()); window.removeEventListener('focus', refresh); };
  }, []);

  // Per-prompt global hotkeys fire while another app has focus; report failures here.
  useEffect(() => {
    const unlisten = listen<string>('hotkey://failed', e => toast.error(`Hotkey failed: ${e.payload}`));
    return () => { unlisten.then(f => f()); };
  }, []);

  return (
    <div className="min-h-screen bg-canvas text-primary flex flex-col font-sans transition-colors duration-200">
        {/* Bleeding-Edge Navigation Header */}
        <header className="sticky top-0 z-40 bg-surface/80 backdrop-blur-md border-b border-border-subtle">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex items-center justify-between h-16">
              {/* Left: Brand Emblem & Title */}
              <div className="flex items-center gap-4">
                <NavLink to="/" className="flex items-center gap-2.5 group">
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-indigo-600 via-indigo-500 to-purple-500 flex items-center justify-center text-white shadow-glow-primary/40 group-hover:scale-105 transition-transform">
                    <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="4 17 10 11 4 5"></polyline>
                      <line x1="12" y1="19" x2="20" y2="19"></line>
                    </svg>
                  </div>
                  <span className="text-base font-bold tracking-tight bg-gradient-to-r from-primary-400 via-indigo-400 to-purple-400 bg-clip-text text-transparent">
                    PromptPro
                  </span>
                </NavLink>

                <DesktopNav />
              </div>

              {/* Right: palette shortcut & theme switcher */}
              <div className="flex items-center gap-3">

                {/* Quick command shortcut hint / Omnibar trigger */}
                <Tooltip content="Open the Command Deck to find any prompt (Cmd+K)">
                  <button
                    type="button"
                    onClick={() => setOmnibarOpen(true)}
                    className="hidden lg:flex items-center gap-1 text-[11px] text-muted hover:text-primary font-mono bg-canvas hover:bg-surface-elevated px-2.5 py-1 rounded-lg border border-border-subtle transition-all cursor-pointer"
                  >
                    <span>Palette:</span>
                    <kbd className="px-1.5 py-0.5 rounded bg-surface border border-border-subtle text-primary font-semibold">⌘K</kbd>
                  </button>
                </Tooltip>

                <MobileNav />

                {/* Theme Toggle Button */}
                <Tooltip content={`Switch between light and dark (now: ${mode})`}>
                  <button
                    type="button"
                    onClick={toggleTheme}
                    className="p-2 rounded-xl bg-canvas hover:bg-surface-elevated text-secondary hover:text-primary border border-border-subtle transition-all"
                    aria-label="Toggle color scheme"
                  >
                    {isDark ? (
                      <svg className="w-4 h-4 text-amber-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
                      </svg>
                    ) : (
                      <svg className="w-4 h-4 text-indigo-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
                      </svg>
                    )}
                  </button>
                </Tooltip>
              </div>
            </div>
          </div>
        </header>

        <FirstRunCapture />

        {/* Clean Routed Body */}
        <main className="flex-1">
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/inbox" element={<InboxPage />} />
            <Route path="/queue" element={<ClipQueuePage />} />
            <Route path="/inspector" element={<InspectorPage />} />
            <Route path="/security" element={<SecurityAuditPage />} />
            <Route path="/library" element={<LibraryPage />} />
            <Route path="/experiments" element={<ExperimentsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Routes>
        </main>

        {/* Command Deck Omnibar Modal */}
        <CommandDeckOmnibar
          isOpen={omnibarOpen}
          onClose={() => setOmnibarOpen(false)}
          onSelectPrompt={id => navigate('/', { state: { openPrompt: id } })}
          onOpenInspector={() => navigate('/inspector')}
        />

        <Toaster
          position="bottom-right" // top-right covered the navigation
          theme={isDark ? 'dark' : 'light'}
          toastOptions={{
            style: {
              background: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-subtle)',
            }
          }}
        />
      </div>
  );
}

function App() {
  return (
    <Router>
      <AppContent />
    </Router>
  );
}

export default App;