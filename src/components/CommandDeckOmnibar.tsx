import React, { useState, useEffect, useRef, useMemo } from 'react';
import { usePromptStore } from '../state/promptStore';
import { inPasteOrder, useSecurityStore } from '../state/securityStore';
import { sound } from '../utils/audioFeedback';
import { toast } from 'sonner';
import { copyText } from '../utils/clipboard';
import { Clipboard, Command, Dna, FlaskConical, Globe, Inbox, Keyboard, type LucideIcon, RefreshCw, Rocket, Scissors, Shield, Target, Trash2, Zap } from 'lucide-react';
import { Icon } from './Icon';

interface CommandDeckOmnibarProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectPrompt?: (id: string) => void;
  onOpenInspector?: (text: string) => void;
}

interface PaletteAction {
  id: string;
  title: string;
  subtitle: string;
  category: 'Prompts' | 'Clip Queue' | 'Macros & Directives' | 'Deck Actions';
  badge?: string;
  shortcut?: string;
  icon: LucideIcon;
  perform: () => void;
}

export const CommandDeckOmnibar: React.FC<CommandDeckOmnibarProps> = ({
  isOpen,
  onClose,
  onSelectPrompt,
  onOpenInspector,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const { prompts } = usePromptStore();
  const {
    clipQueue,
    popClipFromQueue,
    clearClipQueue,
    pushClipboardToQueue,
    queueMode,
    setQueueMode,
    mergeSelectedClips,
    selectedClipIndices,
  } = useSecurityStore();

  // Focus input when opened
  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 50);
      sound.play('click');
    }
  }, [isOpen]);

  // Build searchable actions
  const actions: PaletteAction[] = useMemo(() => {
    const list: PaletteAction[] = [];

    // 1. Clip Queue Quick Numbers (1-9)
    // Numbered as {{clip:1}} counts: the clip pasted next first.
    inPasteOrder(clipQueue, queueMode).slice(0, 9).forEach((clip, idx) => {
      const num = idx + 1;
      const snippet = clip.length > 60 ? clip.substring(0, 60) + '...' : clip;
      list.push({
        id: `clip-${idx}`,
        title: snippet,
        subtitle: `Clip ${num} in the queue • Press ${num} to copy`,
        category: 'Clip Queue',
        badge: `#${num}`,
        shortcut: `${num}`,
        icon: Clipboard,
        perform: () => {
          copyText(clip);
          sound.play('copy');
          toast.success(`Copied clip #${num} to the clipboard`);
          onClose();
        },
      });
    });

    // 2. Saved Prompts
    prompts.forEach((p) => {
      list.push({
        id: `prompt-${p.id}`,
        title: p.text.substring(0, 65).replace(/\n/g, ' ') + (p.text.length > 65 ? '...' : ''),
        subtitle: [p.category || 'General', p.tags?.join(' '), 'Click to edit'].filter(Boolean).join(' • '),
        category: 'Prompts',
        badge: p.category,
        icon: Zap,
        perform: () => {
          sound.play('click');
          if (onSelectPrompt) onSelectPrompt(p.id);
          onClose();
        },
      });
    });

    // 3. Directives & Macros
    const macros = [
      { name: '[AUTOSUBMIT]', desc: 'Presses Enter after the prompt is inserted', icon: Rocket },
      { name: '[POPCLIP]', desc: 'Inserts the next clip from the clip queue and takes it off the queue', icon: Inbox },
      { name: '[MIMIC DELAY="20"]', desc: 'Types the text out key by key, for fields that block pasting', icon: Keyboard },
      { name: '[KEYS="Tab|Space|Enter"]', desc: 'Inserts the listed characters: a tab, a space or a line break', icon: Command },
      { name: '{{selection}}', desc: 'Inserts the text selected in the browser or editor', icon: Target },
      { name: '{{clipboard}}', desc: 'Inserts what is on the clipboard', icon: Clipboard },
      { name: '[CLIPBOARDTRIM]', desc: 'Trims spaces and blank lines from the start and end of the clip', icon: Scissors },
      { name: '[URL]', desc: 'Inserts the address of the current web page', icon: Globe },
      { name: '[DOMAIN]', desc: 'Inserts the domain of the current web page', icon: Shield },
    ];

    macros.forEach((m) => {
      list.push({
        id: `macro-${m.name}`,
        title: m.name,
        subtitle: m.desc,
        category: 'Macros & Directives',
        badge: 'Macro',
        icon: m.icon,
        perform: () => {
          copyText(m.name);
          sound.play('macro');
          toast.success(`Copied directive ${m.name}`);
          onClose();
        },
      });
    });

    // 4. Deck Actions
    list.push({
      id: 'action-grab-clipboard',
      title: 'Add clipboard to queue',
      subtitle: 'Adds what is on the clipboard to the clip queue',
      category: 'Deck Actions',
      badge: 'Capture',
      icon: Inbox,
      perform: async () => {
        const text = await pushClipboardToQueue();
        if (text) {
          sound.play('pop');
          toast.success('Pushed system clipboard to queue head');
        } else {
          toast.error('Clipboard was empty or shielded');
        }
        onClose();
      },
    });

    list.push({
      id: 'action-pop-clip',
      title: `Pop Queue Item (${queueMode} Mode)`,
      subtitle: 'Consume next item from queue into clipboard',
      category: 'Deck Actions',
      badge: queueMode,
      icon: Zap,
      perform: () => {
        const item = popClipFromQueue();
        if (item) {
          copyText(item);
          sound.play('copy');
          toast.success('Popped clip to clipboard');
        } else {
          sound.play('warning');
          toast.error('Queue is empty');
        }
        onClose();
      },
    });

    list.push({
      id: 'action-toggle-mode',
      title: `Switch Queue Mode (Currently: ${queueMode})`,
      subtitle: 'Toggle between First-In First-Out and Last-In First-Out sequencing',
      category: 'Deck Actions',
      icon: RefreshCw,
      perform: () => {
        const next = queueMode === 'FIFO' ? 'LIFO' : 'FIFO';
        setQueueMode(next);
        sound.play('click');
        toast.success(`Switched queue mode to ${next}`);
        onClose();
      },
    });


    if (selectedClipIndices.length > 0) {
      list.push({
        id: 'action-merge-selected',
        title: `Merge ${selectedClipIndices.length} selected clips`,
        subtitle: 'Merge with newlines and push back to queue head',
        category: 'Deck Actions',
        badge: `${selectedClipIndices.length} clips`,
        icon: Dna,
        perform: () => {
          const merged = mergeSelectedClips({ mode: 'newline', pushToQueue: true });
          copyText(merged);
          sound.play('pop');
          toast.success(`Merged ${selectedClipIndices.length} clips to clipboard`);
          onClose();
        },
      });
    }

    list.push({
      id: 'action-open-inspector',
      title: 'Open Text inspector',
      subtitle: 'Count, clean up and transform text',
      category: 'Deck Actions',
      icon: FlaskConical,
      perform: () => {
        if (onOpenInspector) {
          onOpenInspector(clipQueue[0] || '');
        }
        onClose();
      },
    });

    list.push({
      id: 'action-purge-queue',
      title: 'Clear the clip queue',
      subtitle: 'Removes every clip from the queue',
      category: 'Deck Actions',
      icon: Trash2,
      perform: () => {
        clearClipQueue();
        sound.play('purge');
        toast.success('Clip queue cleared');
        onClose();
      },
    });

    return list;
  }, [
    clipQueue,
    prompts,
    queueMode,
    selectedClipIndices,
    onSelectPrompt,
    onOpenInspector,
    onClose,
    popClipFromQueue,
    clearClipQueue,
    pushClipboardToQueue,
    setQueueMode,
    mergeSelectedClips,
  ]);

  // Filter actions based on search query
  const filteredActions = useMemo(() => {
    if (!query.trim()) return actions;
    const lower = query.toLowerCase().trim();
    return actions.filter(
      (a) =>
        a.title.toLowerCase().includes(lower) ||
        a.subtitle.toLowerCase().includes(lower) ||
        a.category.toLowerCase().includes(lower) ||
        (a.badge && a.badge.toLowerCase().includes(lower)) ||
        (a.shortcut && a.shortcut.toLowerCase() === lower)
    );
  }, [actions, query]);

  // Handle keyboard navigation & numeric chording
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // 1-9 direct numeric triggers
      if (/^[1-9]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
        // If user hasn't typed in the query box or wants direct numeric trigger
        if (!query || query === e.key) {
          const num = parseInt(e.key, 10);
          const clipIdx = num - 1;
          if (clipIdx >= 0 && clipIdx < clipQueue.length) {
            e.preventDefault();
            copyText(inPasteOrder(clipQueue, queueMode)[clipIdx]);
            sound.play('copy');
            toast.success(`Copied clip #${num} to the clipboard`);
            onClose();
            return;
          }
        }
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        sound.play('click');
        setSelectedIndex((prev) => (prev + 1) % (filteredActions.length || 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        sound.play('click');
        setSelectedIndex((prev) => (prev - 1 + filteredActions.length) % (filteredActions.length || 1));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const action = filteredActions[selectedIndex];
        if (action) {
          action.perform();
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, filteredActions, selectedIndex, query, clipQueue, queueMode, onClose]);

  // Auto-scroll selected item into view
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const item = list.children[selectedIndex] as HTMLElement | undefined;
    if (item) {
      item.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedIndex]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-20 px-4 bg-black/60 backdrop-blur-sm transition-opacity animate-in fade-in duration-150"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
    >
      <div
        className="w-full max-w-2xl bg-surface-elevated/95 border border-border-prominent rounded-2xl shadow-2xl overflow-hidden backdrop-blur-xl flex flex-col max-h-[70vh] transition-transform animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Header */}
        <div className="flex items-center px-4 py-3.5 border-b border-border-subtle gap-3 bg-surface/50">
          <svg className="w-5 h-5 text-primary-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            aria-label="Search commands, prompts and clips"
            placeholder="Type a command, macro, or prompt... Tap [1-9] for instant clip copy"
            className="w-full bg-transparent text-sm text-primary placeholder:text-muted outline-none font-sans"
            spellCheck={false}
          />
          <kbd className="hidden sm:inline-flex px-1.5 py-0.5 text-[10px] font-mono font-semibold rounded bg-canvas border border-border-subtle text-muted">
            ESC
          </kbd>
        </div>

        {/* Action List */}
        <div ref={listRef} className="flex-1 overflow-y-auto p-2 space-y-1">
          {filteredActions.length === 0 ? (
            <div className="py-12 text-center text-muted text-xs">
              No matching commands or snippets found for &quot;{query}&quot;.
            </div>
          ) : (
            filteredActions.map((action, idx) => {
              const isSelected = idx === selectedIndex;
              return (
                <div
                  key={action.id}
                  onClick={() => action.perform()}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl cursor-pointer transition-all ${
                    isSelected
                      ? 'bg-primary-600 text-white shadow-glow-primary/30'
                      : 'hover:bg-surface text-secondary hover:text-primary'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="text-base shrink-0"><Icon as={action.icon} /></span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`text-xs font-semibold truncate ${isSelected ? 'text-white' : 'text-primary'}`}>
                          {action.title}
                        </span>
                        {action.badge && (
                          <span
                            className={`text-[9px] uppercase font-bold tracking-wider px-1.5 py-0.2 rounded ${
                              isSelected
                                ? 'bg-white/10 text-white'
                                : 'bg-canvas text-secondary border border-border-subtle'
                            }`}
                          >
                            {action.badge}
                          </span>
                        )}
                      </div>
                      <p className={`text-[11px] truncate ${isSelected ? 'text-white/80' : 'text-muted'}`}>
                        {action.subtitle}
                      </p>
                    </div>
                  </div>

                  {action.shortcut && (
                    <kbd
                      className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded shrink-0 ml-2 ${
                        isSelected
                          ? 'bg-white/15 text-white'
                          : 'bg-canvas text-primary-400 border border-border-subtle'
                      }`}
                    >
                      {action.shortcut}
                    </kbd>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer HUD info */}
        <div className="px-4 py-2 border-t border-border-subtle bg-canvas/60 flex items-center justify-between text-[11px] text-muted">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="px-1 py-0.5 bg-surface rounded text-[9px] text-primary border border-border-subtle">↑</kbd>{' '}
              <kbd className="px-1 py-0.5 bg-surface rounded text-[9px] text-primary border border-border-subtle">↓</kbd> navigate
            </span>
            <span>
              <kbd className="px-1 py-0.5 bg-surface rounded text-[9px] text-primary border border-border-subtle">↵</kbd> execute
            </span>
            <span className="hidden sm:inline">
              <kbd className="px-1 py-0.5 bg-surface rounded text-[9px] text-primary border border-border-subtle">1-9</kbd> copy a clip
            </span>
          </div>
          <span className="font-mono text-[10px]">Command palette</span>
        </div>
      </div>
    </div>
  );
};
