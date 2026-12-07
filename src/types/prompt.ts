/** Mirrors the backend's serialized `db::Prompt` (snake_case on the wire; shared with the native host). */
export interface Prompt {
  id: string
  user_id: string
  text: string
  category: string
  context_id: string
  is_favorite?: boolean
  tags?: string[]
  created_at: string
  updated_at: string
  last_used?: string | null
}

export interface PromptVersion {
  id: string
  promptId: string
  versionNumber: number
  content: string
  notes?: string
  timestamp: Date
}

export interface CreatePromptInput {
  text: string
  category: string
  contextId: string
  tags?: string[]
}

export interface UpdatePromptInput {
  id: string
  text?: string
  category?: string
  contextId?: string
  tags?: string[]
}

export interface CreatePromptVersionInput {
  promptId: string
  content: string
  notes?: string
} 