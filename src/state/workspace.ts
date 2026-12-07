import { invoke } from '@tauri-apps/api/tauri'
import { toast } from 'sonner'
import type { CaptureSettings } from '../pages/InboxPage'

/** Keys older builds kept in browser storage; their contents move to the database once. */
export const LEGACY_KEYS = {
  pins: 'promptpro-pinned-clips',
  scratchpad: 'promptpro-scratchpad',
  ignoredApps: 'promptpro-ignored-apps',
} as const

export type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>

function readList(storage: Storage, key: string): string[] {
  try {
    const parsed = JSON.parse(storage.getItem(key) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : []
  } catch {
    return []
  }
}

/**
 * Copies legacy browser-storage pins, scratchpad and ignored apps into the database, then
 * deletes each key only after its copy succeeded. A non-empty database scratchpad wins.
 */
export async function migrateLegacy(storage: Storage, call: Invoke = invoke as Invoke): Promise<void> {
  const pins = readList(storage, LEGACY_KEYS.pins)
  if (storage.getItem(LEGACY_KEYS.pins) !== null) {
    for (const text of [...pins].reverse()) await call('pin_text', { text })
    storage.removeItem(LEGACY_KEYS.pins)
  }

  const pad = storage.getItem(LEGACY_KEYS.scratchpad)
  if (pad !== null) {
    if (pad.trim() && !(await call<string>('get_scratchpad')).trim()) await call('set_scratchpad', { text: pad })
    storage.removeItem(LEGACY_KEYS.scratchpad)
  }

  const apps = readList(storage, LEGACY_KEYS.ignoredApps)
  if (storage.getItem(LEGACY_KEYS.ignoredApps) !== null) {
    if (apps.length) {
      const settings = await call<CaptureSettings>('get_capture_settings')
      const have = new Set(settings.ignoredApps.map(a => a.toLowerCase()))
      const added = apps.map(a => a.trim()).filter(a => !have.has(a.toLowerCase()))
      if (added.length) await call('set_capture_settings', { settings: { ...settings, ignoredApps: [...settings.ignoredApps, ...added] } })
    }
    storage.removeItem(LEGACY_KEYS.ignoredApps)
  }
}

/** Saves the scratchpad after typing pauses; a failed save is reported, not dropped silently. */
export function debouncedSaver(save: (text: string) => Promise<unknown>, waitMs = 400) {
  let timer: ReturnType<typeof setTimeout> | undefined
  return (text: string) => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      save(text).catch(e => toast.error(`Could not save the scratchpad: ${e}`))
    }, waitMs)
  }
}
