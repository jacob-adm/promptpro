import { create } from 'zustand'
import { PromptVersion } from '../types/prompt'
import { toast } from 'sonner'
import { invoke } from '@tauri-apps/api/tauri'

/** A saved checkpoint of a prompt, as the backend sends it. */
export interface Version {
  id: string
  prompt_id: string
  version_number: number
  content: string
  notes: string | null
  timestamp: string
}

interface VersionStore {
  versions: Version[]
  selectedVersionId: string | null
  isLoading: boolean
  error: string | null
  selectedVersion: PromptVersion | null
  setSelectedVersion: (version: PromptVersion | null) => void
  fetchVersions: (promptId: string) => Promise<void>
  createVersion: (promptId: string, content: string, notes?: string) => Promise<Version>
  handleVersionSelect: (versionId: string) => void
}

export const useVersionStore = create<VersionStore>((set) => ({
  versions: [],
  selectedVersionId: null,
  isLoading: false,
  error: null,
  selectedVersion: null,

  fetchVersions: async (promptId: string) => {
    set({ isLoading: true, error: null })
    try {
      const versions = await invoke<Version[]>('get_prompt_versions', { promptId })
      set({ versions })
    } catch (error) {
      set({ error: 'Failed to fetch versions' })
      toast.error('Failed to fetch versions')
    } finally {
      set({ isLoading: false })
    }
  },

  // Throws on failure, so the caller reports the one outcome.
  createVersion: async (promptId: string, content: string, notes?: string) => {
    const version = await invoke<Version>('create_prompt_version', {
      input: { promptId, content, notes: notes?.trim() || null },
    })
    set((state) => ({ versions: [version, ...state.versions] })) // newest first, like the backend
    return version
  },

  handleVersionSelect: (versionId: string) => {
    set({ selectedVersionId: versionId })
  },

  setSelectedVersion: (version: PromptVersion | null) => {
    set({ selectedVersion: version })
  },
})) 