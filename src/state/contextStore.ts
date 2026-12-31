import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/tauri';
import { toast } from 'sonner';

export interface Context {
  id: string;
  name: string;
  userId: string;
}

interface ContextStore {
  contexts: Context[];
  selectedContextId: string | undefined;
  isLoading: boolean;
  error: string | null;
  fetchContexts: () => Promise<void>;
  /** Reads the contexts again after a change made outside the window, without a loading state. */
  refreshContexts: () => Promise<void>;
  selectContext: (contextId: string) => void;
  createContext: (name: string) => Promise<Context>;
  renameContext: (id: string, name: string) => Promise<void>;
  /** Deletes a context; its prompts move to Default Context. Resolves to how many moved. */
  deleteContext: (id: string) => Promise<number>;
}

export const useContextStore = create<ContextStore>((set) => ({
  contexts: [],
  selectedContextId: undefined,
  isLoading: false,
  error: null,

  fetchContexts: async () => {
    set({ isLoading: true, error: null });
    try {
      const contexts = await invoke<Context[]>('get_contexts');
      set({ contexts, isLoading: false });
    } catch (error) {
      set({ error: 'Failed to fetch contexts', isLoading: false });
      toast.error('Failed to fetch contexts');
    }
  },

  refreshContexts: async () => {
    try {
      const contexts = await invoke<Context[]>('get_contexts');
      set((state) => ({
        contexts,
        selectedContextId: contexts.some(c => c.id === state.selectedContextId) ? state.selectedContextId : state.selectedContextId && 'default',
      }));
    } catch {
      // Best effort: the list stays as it was, and the next focus tries again.
    }
  },

  selectContext: (contextId: string) => {
    set({ selectedContextId: contextId });
  },

  // The one list of contexts: the Contexts panel and the prompt editor both read it.
  createContext: async (name: string) => {
    const newContext = await invoke<Context>('create_context', { input: { name } });
    set((state) => ({ contexts: [...state.contexts, newContext] }));
    return newContext;
  },

  renameContext: async (id: string, name: string) => {
    const saved = await invoke<string>('rename_context', { id, name });
    set((state) => ({ contexts: state.contexts.map(c => (c.id === id ? { ...c, name: saved } : c)) }));
  },

  deleteContext: async (id: string) => {
    const moved = await invoke<number>('delete_context', { id });
    set((state) => ({
      contexts: state.contexts.filter(c => c.id !== id),
      selectedContextId: state.selectedContextId === id ? 'default' : state.selectedContextId,
    }));
    return moved;
  },
})); 