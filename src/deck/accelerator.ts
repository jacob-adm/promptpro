/** Turns a key press into a Tauri global-shortcut accelerator, or null if it is not a full combo. */
export function toAccelerator(e: {
  code: string
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
}): string | null {
  const key =
    /^Key[A-Z]$/.test(e.code) ? e.code.slice(3)
    : /^Digit[0-9]$/.test(e.code) ? e.code.slice(5)
    : /^F([1-9]|1[0-9]|2[0-4])$/.test(e.code) ? e.code
    : e.code === 'Space' ? 'Space'
    : null
  if (!key) return null // modifier-only or unsupported key
  const mods = [e.metaKey && 'Cmd', e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean)
  if (!e.metaKey && !e.ctrlKey && !e.altKey) return null // a bare key would block normal typing
  return [...mods, key].join('+')
}
