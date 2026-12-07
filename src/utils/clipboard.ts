import { invoke } from '@tauri-apps/api/tauri'

/**
 * Copies text from one of PromptPro's own Copy buttons. Goes through the backend so the
 * clipboard watcher knows PromptPro wrote it and does not add it to the Inbox.
 */
export const copyText = (text: string): Promise<void> => invoke<void>('copy_text', { text })

/** The text on the clipboard ("" when it holds none), read through the backend: the webview's
 * own clipboard API on macOS needs a real click and then a second click on WebKit's Paste button. */
export const readText = (): Promise<string> => invoke<string>('read_text')
