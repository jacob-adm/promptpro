import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/tauri'
import { listen } from '@tauri-apps/api/event'
import { toast } from 'sonner'
import { InboxImage } from '../components/InboxImage'
import { Circle, Pause } from 'lucide-react';
import { Icon } from '../components/Icon';

export interface InboxItem {
  id: string
  text: string
  sourceApp: string | null
  createdAt: string
  lastSeen: string
  deletedAt: string | null
  /** Set when the clip is a picture; `text` is then its label. */
  image: string | null
}

export interface CaptureSettings {
  paused: boolean
  ignoredApps: string[]
  minChars: number
  maxBytes: number
  maxItems: number
  captureImages: boolean
  sound: boolean
  asked: boolean
}

/** Case-insensitive match on the text or the app it was copied from. */
export function filterInbox(items: InboxItem[], query: string): InboxItem[] {
  const q = query.trim().toLowerCase()
  if (!q) return items
  return items.filter(i => i.text.toLowerCase().includes(q) || (i.sourceApp ?? '').toLowerCase().includes(q))
}

/** Parses the ignored-apps box: one app per line or comma-separated, trimmed, no blanks or repeats. */
export function parseAppList(raw: string): string[] {
  const seen = new Set<string>()
  return raw
    .split(/[\n,]/)
    .map(s => s.trim())
    .filter(s => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()))
}

const when = (iso: string) => new Date(iso).toLocaleString()

export const InboxPage: React.FC = () => {
  const [tab, setTab] = useState<'inbox' | 'trash'>('inbox')
  const [items, setItems] = useState<InboxItem[]>([])
  const [query, setQuery] = useState('')
  const [settings, setSettings] = useState<CaptureSettings | null>(null)
  const [appsDraft, setAppsDraft] = useState('')

  // The tab now showing, and the newest list request: a list that answers after the person has
  // switched tabs, or after a newer request, must not replace what is on screen.
  const showing = useRef(tab)
  showing.current = tab
  const latest = useRef(0)
  const load = useCallback(async () => {
    const request = ++latest.current
    try {
      const list = await invoke<InboxItem[]>('get_inbox', { trash: showing.current === 'trash' })
      if (request === latest.current) setItems(list)
    } catch (e) {
      if (request === latest.current) toast.error(`Could not load the Inbox: ${e}`)
    }
  }, [])

  useEffect(() => {
    load()
    const unlisten = listen('inbox://changed', load)
    return () => { unlisten.then(f => f()) }
  }, [load, tab])

  // Capture can also be paused from the tray, the Dock menu and the command line. They send
  // inbox://changed, so the settings are read again; an ignored-apps list being typed is kept.
  const latestSettings = useRef(0)
  const appsLoaded = useRef(false)
  const loadSettings = useCallback(async () => {
    const request = ++latestSettings.current
    try {
      const s = await invoke<CaptureSettings>('get_capture_settings')
      if (request !== latestSettings.current) return
      setSettings(s)
      if (!appsLoaded.current) setAppsDraft(s.ignoredApps.join('\n'))
      appsLoaded.current = true
    } catch (e) {
      if (request === latestSettings.current) toast.error(`Could not load capture settings: ${e}`)
    }
  }, [])

  useEffect(() => {
    loadSettings()
    const unlisten = listen('inbox://changed', loadSettings)
    return () => { unlisten.then(f => f()) }
  }, [loadSettings])

  /** Saves only `change`, on top of the stored settings: this page's copy may be out of date. */
  const saveSettings = async (change: Partial<CaptureSettings>) => {
    try {
      const stored = await invoke<CaptureSettings>('get_capture_settings')
      await invoke('set_capture_settings', { settings: { ...stored, ...change } })
      if (change.ignoredApps) setAppsDraft(change.ignoredApps.join('\n'))
      await loadSettings()
      toast.success(change.paused ? 'Capture paused' : 'Capture settings saved')
    } catch (e) {
      toast.error(`Could not save capture settings: ${e}`)
    }
  }

  const act = async (cmd: string, args: Record<string, unknown>, done: string) => {
    try {
      await invoke(cmd, args)
      toast.success(done)
      await load()
    } catch (e) {
      toast.error(String(e))
    }
  }

  const promote = async (item: InboxItem) => {
    try {
      await invoke('promote_inbox_item', { id: item.id, category: 'Inbox' })
      toast.success('Saved as a prompt in "Inbox"')
    } catch (e) {
      toast.error(`Could not save as prompt: ${e}`)
    }
  }

  const shown = useMemo(() => filterInbox(items, query), [items, query])

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 space-y-4">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-lg font-semibold text-primary mr-auto">Inbox</h1>
        {settings && (
          <div className="flex items-center gap-2">
            <span role="status" className={`text-xs font-medium flex items-center gap-1 ${settings.paused ? 'text-amber-500' : 'text-secondary'}`}>
              {settings.paused ? <><Icon as={Pause} /> Capture paused</> : <><Icon as={Circle} className="fill-current" /> Capturing</>}
            </span>
            <button
              onClick={() => saveSettings({ paused: !settings.paused })}
              className="px-3 py-1.5 rounded-lg text-xs font-medium border border-border text-secondary hover:text-primary"
            >
              {settings.paused ? 'Resume capture' : 'Pause capture'}
            </button>
          </div>
        )}
        <div role="tablist" className="flex gap-1">
          {(['inbox', 'trash'] as const).map(t => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
              className={`px-3 py-1.5 rounded-lg text-xs ${tab === t ? 'bg-primary-500/10 text-primary-400' : 'text-secondary'}`}>
              {t === 'inbox' ? 'Inbox' : 'Trash'}
            </button>
          ))}
        </div>
      </header>

      <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Filter by text or app…" aria-label="Filter Inbox"
        className="w-full px-3 py-2 bg-canvas text-sm text-primary rounded-lg border border-border" />

      {tab === 'trash' && items.length > 0 && (
        <button onClick={() => act('empty_inbox_trash', {}, 'Trash emptied')} className="text-xs text-red-500 underline">
          Empty trash
        </button>
      )}

      <ul className="space-y-2">
        {shown.length === 0 && (
          <li className="text-sm text-muted py-6 text-center">
            {query ? 'Nothing matches.' : tab === 'inbox' ? 'Copy some text in any app and it appears here.' : 'Trash is empty.'}
          </li>
        )}
        {shown.map(item => (
          <li key={item.id} className="p-3 rounded-lg border border-border bg-surface">
            {item.image
              ? <InboxImage id={item.id} alt={item.text} />
              : <pre className="text-sm text-primary whitespace-pre-wrap break-words max-h-40 overflow-y-auto">{item.text}</pre>}
            <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-muted">
              <span>{item.sourceApp ?? 'Unknown app'} · {when(tab === 'trash' && item.deletedAt ? item.deletedAt : item.lastSeen)}</span>
              <span className="ml-auto flex gap-3">
                {tab === 'inbox' ? (
                  <>
                    {!item.image && <button onClick={() => promote(item)} className="text-primary-400 hover:underline">Save as prompt</button>}
                    <button onClick={() => act('delete_inbox_item', { id: item.id }, 'Moved to trash')} className="hover:underline">Delete</button>
                  </>
                ) : (
                  <button onClick={() => act('restore_inbox_item', { id: item.id }, 'Restored')} className="text-primary-400 hover:underline">Restore</button>
                )}
              </span>
            </div>
          </li>
        ))}
      </ul>

      {settings && (
        <details className="rounded-lg border border-border p-3">
          <summary className="text-sm text-secondary cursor-pointer">Privacy filters</summary>
          <p className="mt-2 text-xs text-muted">
            Nothing is captured while one of these apps is in front. Text that looks like an API key, private key, token,
            card or social-security number is never captured, whatever the app. Neither is anything a password manager
            marks as private on the clipboard.
          </p>
          <div className="mt-3 space-y-1">
            <label className="flex items-center gap-2 text-xs text-secondary">
              <input type="checkbox" checked={settings.captureImages}
                onChange={e => saveSettings({ captureImages: e.target.checked })} />
              Capture copied pictures (screenshots, images)
            </label>
            <label className="flex items-center gap-2 text-xs text-secondary">
              <input type="checkbox" checked={settings.sound}
                onChange={e => saveSettings({ sound: e.target.checked })} />
              Play a quiet sound when something is captured
            </label>
          </div>
          <label htmlFor="ignored-apps" className="block mt-3 text-xs font-semibold text-secondary">Ignored apps (one per line)</label>
          <textarea id="ignored-apps" rows={6} value={appsDraft} onChange={e => setAppsDraft(e.target.value)}
            className="w-full mt-1 px-3 py-2 bg-canvas text-sm text-primary rounded-lg border border-border" />
          <button onClick={() => saveSettings({ ignoredApps: parseAppList(appsDraft) })}
            className="mt-2 px-3 py-1.5 rounded-lg text-xs bg-primary-500 text-white">Save filters</button>
        </details>
      )}
    </div>
  )
}
