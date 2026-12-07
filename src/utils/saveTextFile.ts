import { invoke } from '@tauri-apps/api/tauri'

/**
 * Asks where to save `text` with the native save dialog, which the backend opens itself: this only
 * suggests a file name, never a path. Resolves to the path written, or null when the dialog was
 * cancelled. Throws if the write fails.
 */
export async function saveTextFile(defaultName: string, text: string): Promise<string | null> {
  return (await invoke<string | null>('save_text_file', { defaultName, text })) ?? null
}
