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
  selectContext: (contextId: string) => void;
  createContext: (name: string) => Promise<Context>;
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

  selectContext: (contextId: string) => {
    set({ selectedContextId: contextId });
  },

  // The one list of contexts: the Contexts panel and the prompt editor both read it.
  createContext: async (name: string) => {
    const newContext = await invoke<Context>('create_context', { input: { name } });
    set((state) => ({ contexts: [...state.contexts, newContext] }));
    return newContext;
  },
})); 