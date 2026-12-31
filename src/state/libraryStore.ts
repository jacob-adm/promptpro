import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/tauri';
import { toast } from 'sonner';

interface Library {
  id: string;
  name: string;
  ownerId: string;
  description?: string;
  createdAt?: string;
}

interface LibraryStore {
  libraries: Library[];
  selectedLibraryId: string | undefined;
  isLoading: boolean;
  error: string | null;
  fetchLibraries: () => Promise<Library[]>;
  /** Reads the libraries again after a change made outside the window, without a loading state. */
  refreshLibraries: () => Promise<void>;
  selectLibrary: (libraryId: string) => void;
  createLibrary: (name: string, description?: string) => Promise<Library>;
  addPromptToLibrary: (libraryId: string, promptId: string) => Promise<void>;
  removePromptFromLibrary: (libraryId: string, promptId: string) => Promise<void>;
  shareLibrary: (libraryId: string, email: string, permission: 'read' | 'edit') => Promise<void>;
  revokeAccess: (libraryId: string, sharedWith: string) => Promise<void>;
}

interface RawLibraryResponse {
  id: string;
  name: string;
  owner_id: string;
  description?: string;
  created_at?: string;
}

const fromBackend = (lib: RawLibraryResponse): Library => ({
  id: lib.id,
  name: lib.name,
  ownerId: lib.owner_id,
  description: lib.description,
  createdAt: lib.created_at,
});

export const useLibraryStore = create<LibraryStore>((set) => ({
  libraries: [],
  selectedLibraryId: undefined,
  isLoading: false,
  error: null,

  fetchLibraries: async () => {
    set({ isLoading: true, error: null });
    try {
      const libraries = await invoke<RawLibraryResponse[]>('get_libraries');
      const mapped = libraries.map(fromBackend);
      set({ libraries: mapped, isLoading: false });
      return mapped;
    } catch (error) {
      set({ error: 'Failed to fetch libraries', isLoading: false });
      toast.error('Failed to fetch libraries');
      throw error;
    }
  },

  refreshLibraries: async () => {
    try {
      set({ libraries: (await invoke<RawLibraryResponse[]>('get_libraries')).map(fromBackend) });
    } catch {
      // Best effort: the list stays as it was, and the next focus tries again.
    }
  },

  selectLibrary: (libraryId: string) => {
    set({ selectedLibraryId: libraryId });
  },

  createLibrary: async (name: string, description?: string) => {
    set({ isLoading: true, error: null });
    try {
      const library = await invoke<Library>('create_library', { input: { name, description } });
      set((state) => ({
        libraries: [...state.libraries, library],
        isLoading: false,
      }));
      return library;
    } catch (error) {
      set({ error: 'Failed to create library', isLoading: false });
      toast.error('Failed to create library');
      throw error;
    }
  },

  addPromptToLibrary: async (libraryId: string, promptId: string) => {
    set({ isLoading: true, error: null });
    try {
      await invoke('add_prompt_to_library', { libraryId, promptId });
      toast.success('Prompt added to library');
    } catch (error) {
      set({ error: 'Failed to add prompt to library', isLoading: false });
      toast.error('Failed to add prompt to library');
    } finally {
      set({ isLoading: false });
    }
  },

  removePromptFromLibrary: async (libraryId: string, promptId: string) => {
    set({ isLoading: true, error: null });
    try {
      await invoke('remove_prompt_from_library', { libraryId, promptId });
      toast.success('Prompt removed from library');
    } catch (error) {
      set({ error: 'Failed to remove prompt from library', isLoading: false });
      toast.error('Failed to remove prompt from library');
    } finally {
      set({ isLoading: false });
    }
  },

  shareLibrary: async (libraryId: string, email: string, permission: 'read' | 'edit') => {
    set({ isLoading: true, error: null });
    try {
      await invoke('share_library', { input: { libraryId, email, permission } });
      toast.success('Library shared successfully');
    } catch (error) {
      set({ error: 'Failed to share library', isLoading: false });
      toast.error('Failed to share library');
    } finally {
      set({ isLoading: false });
    }
  },

  revokeAccess: async (libraryId: string, sharedWith: string) => {
    set({ isLoading: true, error: null });
    try {
      await invoke('revoke_library_access', { input: { libraryId, sharedWith } });
      toast.success('Access revoked successfully');
    } catch (error) {
      set({ error: 'Failed to revoke access', isLoading: false });
      toast.error('Failed to revoke access');
    } finally {
      set({ isLoading: false });
    }
  },
})); 