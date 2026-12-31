import { scanForSecrets, type SecretIssue } from '../utils/secretScanner';
import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/tauri';
import { toast } from 'sonner';
import { debouncedSaver, migrateLegacy } from './workspace';
import { readText } from '../utils/clipboard';

const saveScratchpad = debouncedSaver(text => invoke('set_scratchpad', { text }));

export type { SecretIssue } from '../utils/secretScanner';

/**
 * Where the clip at `index` of the queue comes in paste order: 0 is pasted next.
 * New clips go to the front of the queue, so oldest first pastes from the end.
 */
export function pastePosition(index: number, length: number, mode: 'FIFO' | 'LIFO'): number {
  return mode === 'FIFO' ? length - 1 - index : index;
}

/** The queue in paste order: the clip pasted next comes first. */
export function inPasteOrder(queue: string[], mode: 'FIFO' | 'LIFO'): string[] {
  return mode === 'FIFO' ? [...queue].reverse() : queue;
}

export interface RemovedClip {
  id: string;
  text: string;
  removedAt: string;
}

export interface IgnoredMediaSettings {
  html: boolean;
  richText: boolean;
  files: boolean;
  images: boolean;
}

interface SecurityState {
  clipQueue: string[];
  pinnedClips: string[];
  removedQueue: RemovedClip[];
  scratchpadText: string;
  queueMode: 'FIFO' | 'LIFO';
  setQueueMode: (mode: 'FIFO' | 'LIFO') => void;
  scanForSecrets: (text: string) => SecretIssue[];
  addClipToQueue: (clip: string, meta?: { appName?: string; mediaType?: 'text' | 'html' | 'richText' | 'files' | 'images' }) => boolean;
  popClipFromQueue: () => string | null;
  /** Takes clips that a prompt used off the queue, each at the place nearest to being pasted next. */
  takeUsedClips: (used: string[]) => void;
  /** Brings back the queue the backend kept, in paste order, when the window was closed and opened again. */
  restoreQueue: (saved: string[]) => void;
  /** Adds a clip from the global hotkey, as Add clipboard does; returns what to tell the person. */
  addFromHotkey: (clip: string) => Promise<{ added: boolean; message: string }>;
  clearClipQueue: () => void;
  removeClipAt: (index: number) => void;
  /** Reads the pinned clips again, after something outside the window changed the library. */
  refreshPins: () => Promise<void>;
  pinClip: (clip: string) => Promise<void>;
  unpinClip: (clip: string) => Promise<void>;
  isClipPinned: (clip: string) => boolean;
  moveClip: (fromIndex: number, toIndex: number) => void;
  updateClipAt: (index: number, newClip: string) => void;
  clearPinnedClips: () => Promise<void>;
  importQueue: (clips: string[]) => void;
  pushClipboardToQueue: (text?: string, appName?: string) => Promise<string | null>;
  // Recycle Bin
  restoreClip: (idOrIndex: string | number) => void;
  permanentlyDeleteRemovedClip: (idOrIndex: string | number) => void;
  clearRemovedClips: () => void;
  // Scratchpad
  /** Loads pins and the scratchpad from the database, moving any legacy browser-storage copies first. */
  loadWorkspace: () => Promise<void>;
  setScratchpadText: (text: string) => void;
  appendToScratchpad: (text: string, separator?: string) => void;
  clearScratchpad: () => void;
  // Ignored Applications & Media Filters
  ignoredApplications: string[];
  customIgnoredApplications: string[];
  addIgnoredApplication: (appName: string) => void;
  removeIgnoredApplication: (appName: string) => void;
  isApplicationIgnored: (appName: string) => boolean;
  ignoredMedia: IgnoredMediaSettings;
  setIgnoredMedia: (media: Partial<IgnoredMediaSettings>) => void;
  maxClipSizeBytes: number;
  setMaxClipSizeBytes: (bytes: number) => void;
  shouldIgnoreClip: (
    content: string,
    meta?: {
      appName?: string;
      mediaType?: 'text' | 'html' | 'richText' | 'files' | 'images';
      sizeBytes?: number;
    }
  ) => boolean;
  // Multi-select actions
  selectedClipIndices: number[];
  toggleSelectClipIndex: (index: number) => void;
  /** Selects the clips at `indices` (indices into the whole queue), or every clip. */
  selectAllClips: (indices?: number[]) => void;
  clearSelectedClips: () => void;
  isClipSelected: (index: number) => boolean;
  mergeSelectedClips: (options?: { separator?: string; mode?: 'newline' | 'comma' | 'json' | 'custom'; trim?: boolean; pushToQueue?: boolean }) => string;
  batchDeleteSelectedClips: () => number;
  batchPinSelectedClips: () => number;
  cleanseSelectedClips: () => void;
}

export const DEFAULT_IGNORED_APPLICATIONS = [
  '1Password',
  'Bitwarden',
  'KeePassXC',
  'KeePass',
  'LastPass',
  'Dashlane',
  'Keychain Access',
  'Enpass',
  'RoboForm',
  'Terminal',
  'iTerm2'
];

export const DEFAULT_IGNORED_MEDIA: IgnoredMediaSettings = {
  html: false,
  richText: false,
  files: false,
  images: false,
};

export const DEFAULT_MAX_CLIP_SIZE_BYTES = 524288; // 512 KB

export const useSecurityStore = create<SecurityState>((set, get) => {
  let customAppsSaved: string[] = [];
  try {
    const raw = localStorage.getItem('promptpro-ignored-apps');
    if (raw) customAppsSaved = JSON.parse(raw);
  } catch { /* best-effort: non-fatal */ }

  let ignoredMediaSaved: IgnoredMediaSettings = { ...DEFAULT_IGNORED_MEDIA };
  try {
    const raw = localStorage.getItem('promptpro-ignored-media');
    if (raw) ignoredMediaSaved = { ...DEFAULT_IGNORED_MEDIA, ...JSON.parse(raw) };
  } catch { /* best-effort: non-fatal */ }

  let maxClipSizeSaved = DEFAULT_MAX_CLIP_SIZE_BYTES;
  try {
    const raw = localStorage.getItem('promptpro-max-clip-size');
    if (raw) {
      const parsed = parseInt(raw, 10);
      if (!isNaN(parsed) && parsed > 0) maxClipSizeSaved = parsed;
    }
  } catch { /* best-effort: non-fatal */ }

  let removedSaved: RemovedClip[] = [];
  try {
    const raw = localStorage.getItem('promptpro-removed-clips');
    if (raw) removedSaved = JSON.parse(raw);
  } catch { /* best-effort: non-fatal */ }

  return {
    ignoredApplications: DEFAULT_IGNORED_APPLICATIONS,
    customIgnoredApplications: customAppsSaved,
    ignoredMedia: ignoredMediaSaved,
    maxClipSizeBytes: maxClipSizeSaved,
    clipQueue: [],
    pinnedClips: [],
    removedQueue: removedSaved,
    scratchpadText: '',

    loadWorkspace: async () => {
      try {
        await migrateLegacy(localStorage);
        const [pins, pad] = await Promise.all([invoke<string[]>('get_pins'), invoke<string>('get_scratchpad')]);
        set({ pinnedClips: pins, scratchpadText: pad });
      } catch (e) {
        toast.error(`Could not load pins and scratchpad: ${e}`);
      }
    },
    queueMode: 'FIFO',

    setQueueMode: (mode: 'FIFO' | 'LIFO') => {
      set({ queueMode: mode });
    },

    scanForSecrets: (text: string): SecretIssue[] => scanForSecrets(text),

    addClipToQueue: (clip: string, meta?: { appName?: string; mediaType?: 'text' | 'html' | 'richText' | 'files' | 'images' }) => {
      if (!clip) return false;
      if (get().shouldIgnoreClip(clip, meta)) {
        return false;
      }
      set(state => ({ clipQueue: [clip, ...state.clipQueue] }));
      return true;
    },

    popClipFromQueue: () => {
      const queue = get().clipQueue;
      if (queue.length === 0) return null;
      const mode = get().queueMode;
      const next = queue.findIndex((_, i) => pastePosition(i, queue.length, mode) === 0);
      set({ clipQueue: queue.filter((_, i) => i !== next) });
      return queue[next];
    },

    restoreQueue: (saved: string[]) => {
      if (saved.length && !get().clipQueue.length) set({ clipQueue: inPasteOrder(saved, get().queueMode) });
    },

    addFromHotkey: async (clip: string) => {
      if (await get().pushClipboardToQueue(clip)) {
        const n = get().clipQueue.length;
        return { added: true, message: `Added to the clip queue: ${n} clip${n === 1 ? '' : 's'}.` };
      }
      const why = get().scanForSecrets(clip).length ? 'it looks like a secret' : 'it is larger than the clip size limit';
      return { added: false, message: `Not added to the clip queue: ${why}.` };
    },

    takeUsedClips: (used: string[]) => {
      const mode = get().queueMode;
      const left = [...inPasteOrder(get().clipQueue, mode)];
      for (const clip of used) {
        const i = left.indexOf(clip);
        if (i >= 0) left.splice(i, 1);
      }
      set({ clipQueue: inPasteOrder(left, mode), selectedClipIndices: [] });
    },

    clearClipQueue: () => {
      const current = get().clipQueue;
      if (current.length > 0) {
        const timestamp = new Date().toISOString();
        const newRemoved: RemovedClip[] = current.map((text, i) => ({
          id: `rm-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
          text,
          removedAt: timestamp
        }));
        const updatedRemoved = [...newRemoved, ...get().removedQueue].slice(0, 100);
        try {
          localStorage.setItem('promptpro-removed-clips', JSON.stringify(updatedRemoved));
        } catch { /* best-effort: non-fatal */ }
        set({ clipQueue: [], removedQueue: updatedRemoved });
      } else {
        set({ clipQueue: [] });
      }
    },

    removeClipAt: (index: number) => {
      const queue = get().clipQueue;
      if (index < 0 || index >= queue.length) return;
      const targetText = queue[index];
      const newQueue = queue.filter((_, i) => i !== index);
      const newRemoved: RemovedClip = {
        id: `rm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        text: targetText,
        removedAt: new Date().toISOString()
      };
      const updatedRemoved = [newRemoved, ...get().removedQueue].slice(0, 100);
      try {
        localStorage.setItem('promptpro-removed-clips', JSON.stringify(updatedRemoved));
      } catch { /* best-effort: non-fatal */ }
      set({
        clipQueue: newQueue,
        removedQueue: updatedRemoved
      });
    },

    refreshPins: async () => {
      const pinnedClips = await invoke<string[]>('get_pins').catch(() => get().pinnedClips);
      set({ pinnedClips });
    },

    pinClip: async (clip: string) => {
      if (!clip.trim()) return;
      try {
        await invoke('pin_text', { text: clip });
        set({ pinnedClips: await invoke<string[]>('get_pins') });
      } catch (e) {
        toast.error(`Could not pin: ${e}`);
      }
    },

    unpinClip: async (clip: string) => {
      try {
        await invoke('unpin_text', { text: clip });
        set({ pinnedClips: await invoke<string[]>('get_pins') });
      } catch (e) {
        toast.error(`Could not unpin: ${e}`);
      }
    },

    isClipPinned: (clip: string) => {
      return get().pinnedClips.includes(clip);
    },

    moveClip: (fromIndex: number, toIndex: number) => {
      const queue = [...get().clipQueue];
      if (
        fromIndex < 0 ||
        fromIndex >= queue.length ||
        toIndex < 0 ||
        toIndex >= queue.length ||
        fromIndex === toIndex
      ) {
        return;
      }
      const [item] = queue.splice(fromIndex, 1);
      queue.splice(toIndex, 0, item);
      set({ clipQueue: queue });
    },

    updateClipAt: (index: number, newClip: string) => {
      if (index < 0 || !newClip) return;
      set(state => {
        const queue = [...state.clipQueue];
        if (index < queue.length) {
          queue[index] = newClip;
        }
        return { clipQueue: queue };
      });
    },

    clearPinnedClips: async () => {
      try {
        for (const text of get().pinnedClips) await invoke('unpin_text', { text });
      } catch (e) {
        toast.error(`Could not clear pins: ${e}`);
      }
      set({ pinnedClips: await invoke<string[]>('get_pins').catch(() => get().pinnedClips) });
    },

    importQueue: (clips: string[]) => {
      const valid = clips.filter(c => typeof c === 'string' && c.trim().length > 0 && !get().shouldIgnoreClip(c));
      if (valid.length === 0) return;
      set(state => ({
        clipQueue: [...valid, ...state.clipQueue]
      }));
    },

    pushClipboardToQueue: async (text?: string, appName?: string): Promise<string | null> => {
      let content = text;
      if (!content) {
        try {
          content = await readText();
        } catch {
          return null;
        }
      }
      if (!content || !content.trim()) return null;
      const clean = content.trim();
      // Security and ignored filters check
      if (get().shouldIgnoreClip(clean, { appName, sizeBytes: clean.length })) {
        return null;
      }
      set(state => ({
        clipQueue: [clean, ...state.clipQueue.filter(c => c !== clean)]
      }));
      return clean;
    },

    addIgnoredApplication: (appName: string) => {
      const clean = appName.trim();
      if (!clean) return;
      const current = get().customIgnoredApplications;
      if (!current.some(a => a.toLowerCase() === clean.toLowerCase())) {
        const next = [...current, clean];
        try {
          localStorage.setItem('promptpro-ignored-apps', JSON.stringify(next));
        } catch { /* best-effort: non-fatal */ }
        set({ customIgnoredApplications: next });
      }
    },

    removeIgnoredApplication: (appName: string) => {
      const current = get().customIgnoredApplications;
      const next = current.filter(a => a.toLowerCase() !== appName.trim().toLowerCase());
      try {
        localStorage.setItem('promptpro-ignored-apps', JSON.stringify(next));
      } catch { /* best-effort: non-fatal */ }
      set({ customIgnoredApplications: next });
    },

    isApplicationIgnored: (appName: string) => {
      if (!appName) return false;
      const clean = appName.trim().toLowerCase();
      const allApps = [...DEFAULT_IGNORED_APPLICATIONS, ...get().customIgnoredApplications];
      return allApps.some(a => a.toLowerCase() === clean);
    },

    setIgnoredMedia: (media: Partial<IgnoredMediaSettings>) => {
      const next = { ...get().ignoredMedia, ...media };
      try {
        localStorage.setItem('promptpro-ignored-media', JSON.stringify(next));
      } catch { /* best-effort: non-fatal */ }
      set({ ignoredMedia: next });
    },

    setMaxClipSizeBytes: (bytes: number) => {
      if (bytes <= 0) return;
      try {
        localStorage.setItem('promptpro-max-clip-size', bytes.toString());
      } catch { /* best-effort: non-fatal */ }
      set({ maxClipSizeBytes: bytes });
    },

    shouldIgnoreClip: (
      content: string,
      meta?: {
        appName?: string;
        mediaType?: 'text' | 'html' | 'richText' | 'files' | 'images';
        sizeBytes?: number;
      }
    ) => {
      if (!content) return true;

      // 1. Check ignored application name
      if (meta?.appName && get().isApplicationIgnored(meta.appName)) {
        return true;
      }

      // 2. Check clip size
      const size = meta?.sizeBytes ?? content.length;
      if (size > get().maxClipSizeBytes) {
        return true;
      }

      // 3. Check media type
      if (meta?.mediaType && meta.mediaType !== 'text') {
        const ignored = get().ignoredMedia;
        if (meta.mediaType === 'html' && ignored.html) return true;
        if (meta.mediaType === 'richText' && ignored.richText) return true;
        if (meta.mediaType === 'files' && ignored.files) return true;
        if (meta.mediaType === 'images' && ignored.images) return true;
      }

      // 4. Check secrets scanner
      if (get().scanForSecrets(content).length > 0) {
        return true;
      }

      return false;
    },

    restoreClip: (idOrIndex: string | number) => {
      const removed = [...get().removedQueue];
      let targetIndex = -1;
      if (typeof idOrIndex === 'number') {
        targetIndex = idOrIndex;
      } else {
        targetIndex = removed.findIndex(r => r.id === idOrIndex);
      }
      if (targetIndex < 0 || targetIndex >= removed.length) return;
      const [item] = removed.splice(targetIndex, 1);
      try {
        localStorage.setItem('promptpro-removed-clips', JSON.stringify(removed));
      } catch { /* best-effort: non-fatal */ }
      set(state => ({
        removedQueue: removed,
        clipQueue: [item.text, ...state.clipQueue]
      }));
    },

    permanentlyDeleteRemovedClip: (idOrIndex: string | number) => {
      const removed = [...get().removedQueue];
      let targetIndex = -1;
      if (typeof idOrIndex === 'number') {
        targetIndex = idOrIndex;
      } else {
        targetIndex = removed.findIndex(r => r.id === idOrIndex);
      }
      if (targetIndex < 0 || targetIndex >= removed.length) return;
      removed.splice(targetIndex, 1);
      try {
        localStorage.setItem('promptpro-removed-clips', JSON.stringify(removed));
      } catch { /* best-effort: non-fatal */ }
      set({ removedQueue: removed });
    },

    clearRemovedClips: () => {
      try {
        localStorage.removeItem('promptpro-removed-clips');
      } catch { /* best-effort: non-fatal */ }
      set({ removedQueue: [] });
    },

    setScratchpadText: (text: string) => {
      saveScratchpad(text);
      set({ scratchpadText: text });
    },

    appendToScratchpad: (text: string, separator = '\n\n') => {
      const current = get().scratchpadText;
      const updated = current ? `${current}${separator}${text}` : text;
      saveScratchpad(updated);
      set({ scratchpadText: updated });
    },

    clearScratchpad: () => {
      saveScratchpad('');
      set({ scratchpadText: '' });
    },

    // Multi-select actions
    selectedClipIndices: [],

    toggleSelectClipIndex: (index: number) => {
      set(state => {
        const current = state.selectedClipIndices;
        if (current.includes(index)) {
          return { selectedClipIndices: current.filter(i => i !== index) };
        } else {
          return { selectedClipIndices: [...current, index].sort((a, b) => a - b) };
        }
      });
    },

    selectAllClips: (indices?: number[]) => {
      const total = get().clipQueue.length;
      set({ selectedClipIndices: indices ? [...indices] : Array.from({ length: total }, (_, i) => i) });
    },

    clearSelectedClips: () => {
      set({ selectedClipIndices: [] });
    },

    isClipSelected: (index: number) => {
      return get().selectedClipIndices.includes(index);
    },

    mergeSelectedClips: (options?: { separator?: string; mode?: 'newline' | 'comma' | 'json' | 'custom'; trim?: boolean; pushToQueue?: boolean }): string => {
      const { clipQueue, selectedClipIndices } = get();
      if (selectedClipIndices.length === 0) return '';
      
      const indices = [...selectedClipIndices].sort((a, b) => a - b);
      const clips = indices
        .map(i => clipQueue[i])
        .filter((c): c is string => typeof c === 'string');

      const shouldTrim = options?.trim !== false;
      const processed = shouldTrim ? clips.map(c => c.trim()) : clips;

      let merged = '';
      const mode = options?.mode || (options?.separator ? 'custom' : 'newline');
      
      if (mode === 'json') {
        merged = JSON.stringify(processed, null, 2);
      } else if (mode === 'comma') {
        merged = processed.join(', ');
      } else if (mode === 'custom') {
        merged = processed.join(options?.separator ?? '\n');
      } else {
        // default newline
        merged = processed.join('\n');
      }

      if (options?.pushToQueue && merged) {
        get().addClipToQueue(merged, { appName: 'Merged clips' });
      }

      return merged;
    },

    batchDeleteSelectedClips: (): number => {
      const { clipQueue, selectedClipIndices, removedQueue } = get();
      if (selectedClipIndices.length === 0) return 0;

      const indicesSet = new Set(selectedClipIndices);
      const toDelete: RemovedClip[] = [];
      const remaining: string[] = [];

      clipQueue.forEach((clip, idx) => {
        if (indicesSet.has(idx)) {
          toDelete.push({
            id: `del-${Date.now()}-${idx}-${Math.random().toString(36).substring(2, 6)}`,
            text: clip,
            removedAt: new Date().toISOString()
          });
        } else {
          remaining.push(clip);
        }
      });

      const nextRemoved = [...toDelete, ...removedQueue];
      try {
        localStorage.setItem('promptpro-removed-clips', JSON.stringify(nextRemoved));
      } catch { /* best-effort: non-fatal */ }

      set({
        clipQueue: remaining,
        removedQueue: nextRemoved,
        selectedClipIndices: []
      });

      return toDelete.length;
    },

    batchPinSelectedClips: (): number => {
      const { clipQueue, selectedClipIndices, pinnedClips } = get();
      if (selectedClipIndices.length === 0) return 0;

      const toPin = selectedClipIndices
        .map(i => clipQueue[i])
        .filter(Boolean);

      const nextPinned = [...pinnedClips];
      let newlyPinned = 0;

      for (const clip of toPin) {
        if (!nextPinned.includes(clip)) {
          nextPinned.push(clip);
          newlyPinned++;
        }
      }

      const added = nextPinned.filter(c => !pinnedClips.includes(c));
      (async () => {
        try {
          for (const text of added) await invoke('pin_text', { text });
          set({ pinnedClips: await invoke<string[]>('get_pins') });
        } catch (e) {
          toast.error(`Could not pin: ${e}`);
        }
      })();

      set({
        pinnedClips: nextPinned,
        selectedClipIndices: []
      });

      return newlyPinned;
    },

    cleanseSelectedClips: () => {
      const { clipQueue, selectedClipIndices } = get();
      if (selectedClipIndices.length === 0) return;

      const nextQueue = [...clipQueue];
      for (const idx of selectedClipIndices) {
        if (idx >= 0 && idx < nextQueue.length) {
          const raw = nextQueue[idx];
          const cleansed = raw
            .split('\n')
            .map(line => line.trim())
            .join('\n')
            .replace(/\n{3,}/g, '\n\n')
            .trim();
          nextQueue[idx] = cleansed;
        }
      }

      set({ clipQueue: nextQueue });
    }
  };
});
