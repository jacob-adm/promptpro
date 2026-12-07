/**
 * Asks a yes/no question and resolves to the answer. Inside Tauri 1, window.confirm
 * opens a native dialog and returns a Promise, so the answer must be awaited: a bare
 * `if (confirm(...))` sees a Promise, which is always truthy.
 */
export async function ask(message: string): Promise<boolean> {
  return Boolean(await (window.confirm(message) as boolean | Promise<boolean>))
}
