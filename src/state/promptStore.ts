import { create } from 'zustand'
import { Prompt, CreatePromptInput, UpdatePromptInput } from '../types/prompt'
import { toast } from 'sonner'
import { invoke } from '@tauri-apps/api/tauri'

interface PromptState {
  prompts: Prompt[]
  selectedPrompt: Prompt | null
  selectedVersionId: string | null
  isLoading: boolean
  error: string | null
  fetchPrompts: () => Promise<void>
  /** Reloads prompts without the loading state, e.g. after the extension changed them. */
  refreshPrompts: () => Promise<void>
  createPrompt: (input: CreatePromptInput) => Promise<void>
  updatePrompt: (input: UpdatePromptInput) => Promise<void>
  deletePrompt: (id: string) => Promise<void>
  toggleFavorite: (id: string) => Promise<void>
  moveCategory: (id: string, newCategory: string) => Promise<void>
  renameCategory: (oldCategory: string, newCategory: string) => Promise<void>
  setPromptTags: (id: string, tags: string[]) => Promise<void>
  setSelectedPrompt: (prompt: Prompt | null) => void
  setSelectedVersionId: (versionId: string | null) => void
}

type SetState = (partial: Partial<PromptState>) => void

/** Report a failed backend call honestly: record it, tell the user, and rethrow. Never apply the change locally. */
function fail(set: SetState, message: string, error: unknown): never {
  set({ error: message, isLoading: false })
  toast.error(message)
  throw error instanceof Error ? error : new Error(String(error))
}

export const usePromptStore = create<PromptState>()((set, get) => ({
  prompts: [],
  selectedPrompt: null,
  selectedVersionId: null,
  isLoading: false,
  error: null,

  fetchPrompts: async () => {
    set({ isLoading: true, error: null })
    try {
      const prompts = await invoke<Prompt[]>('get_prompts')
      set({ prompts, isLoading: false })
    } catch (error) {
      set({ error: 'Failed to fetch prompts', isLoading: false })
      toast.error('Failed to fetch prompts')
    }
  },

  refreshPrompts: async () => {
    try {
      set({ prompts: await invoke<Prompt[]>('get_prompts') })
    } catch {
      // Best effort: the list stays as it was, and the next focus tries again.
    }
  },

  createPrompt: async (input: CreatePromptInput) => {
    set({ isLoading: true, error: null })
    try {
      const newPrompt = await invoke<Prompt>('create_prompt', { input })
      set(state => ({ prompts: [...state.prompts, newPrompt], isLoading: false }))
      toast.success('Prompt created')
    } catch (error) {
      fail(set, 'Failed to create prompt', error)
    }
  },

  updatePrompt: async (input: UpdatePromptInput) => {
    set({ isLoading: true, error: null })
    try {
      const updatedPrompt = await invoke<Prompt>('update_prompt', { input })
      set(state => ({
        prompts: state.prompts.map(p => (p.id === input.id ? updatedPrompt : p)),
        isLoading: false,
      }))
      toast.success('Prompt updated')
    } catch (error) {
      fail(set, 'Failed to update prompt', error)
    }
  },

  deletePrompt: async (id: string) => {
    set({ isLoading: true, error: null })
    try {
      await invoke('delete_prompt', { id })
      set(state => ({ prompts: state.prompts.filter(p => p.id !== id), isLoading: false }))
      toast.success('Prompt deleted')
    } catch (error) {
      fail(set, 'Failed to delete prompt', error)
    }
  },

  toggleFavorite: async (id: string) => {
    try {
      await invoke('toggle_favorite', { promptId: id })
      set(state => ({
        prompts: state.prompts.map(p => (p.id === id ? { ...p, is_favorite: !p.is_favorite } : p)),
      }))
    } catch (error) {
      fail(set, 'Failed to update favorite', error)
    }
  },

  moveCategory: async (id: string, newCategory: string) => {
    const trimmed = newCategory.trim() || 'General'
    try {
      await invoke('update_prompt', { input: { id, category: trimmed } })
    } catch (error) {
      fail(set, 'Failed to move prompt', error)
    }
    set(state => ({
      prompts: state.prompts.map(p => (p.id === id ? { ...p, category: trimmed, updated_at: new Date().toISOString() } : p)),
      selectedPrompt:
        state.selectedPrompt?.id === id
          ? { ...state.selectedPrompt, category: trimmed, updated_at: new Date().toISOString() }
          : state.selectedPrompt,
    }))
    toast.success(`Moved to "${trimmed}"`)
  },

  renameCategory: async (oldCategory: string, newCategory: string) => {
    const trimmedOld = oldCategory.trim()
    const trimmedNew = newCategory.trim()
    if (!trimmedOld || !trimmedNew || trimmedOld === trimmedNew) return

    const renamed = (cat: string) =>
      cat === trimmedOld
        ? trimmedNew
        : cat.startsWith(trimmedOld + '/')
          ? trimmedNew + cat.substring(trimmedOld.length)
          : null

    // Persist every affected prompt; local state changes only for prompts the backend accepted.
    const affected = get().prompts.flatMap(p => {
      const category = renamed(p.category)
      return category ? [{ id: p.id, category }] : []
    })
    const results = await Promise.allSettled(affected.map(a => invoke('update_prompt', { input: a })))
    const saved = new Map(
      affected.filter((_, i) => results[i].status === 'fulfilled').map(a => [a.id, a.category])
    )
    set(state => ({
      prompts: state.prompts.map(p =>
        saved.has(p.id) ? { ...p, category: saved.get(p.id)!, updated_at: new Date().toISOString() } : p
      ),
    }))
    const failed = affected.length - saved.size
    if (failed > 0) {
      fail(set, `Renamed ${saved.size} of ${affected.length} prompts; ${failed} failed to save`, new Error('partial rename'))
    }
    toast.success(`Renamed category "${trimmedOld}" to "${trimmedNew}"`)
  },

  setPromptTags: async (id: string, tags: string[]) => {
    try {
      await invoke('update_prompt', { input: { id, tags } })
    } catch (error) {
      fail(set, 'Failed to save tags', error)
    }
    set(state => ({
      prompts: state.prompts.map(p => (p.id === id ? { ...p, tags, updated_at: new Date().toISOString() } : p)),
    }))
  },

  setSelectedPrompt: (prompt: Prompt | null) => {
    set({ selectedPrompt: prompt })
  },

  setSelectedVersionId: (versionId: string | null) => {
    set({ selectedVersionId: versionId })
  },
})) 