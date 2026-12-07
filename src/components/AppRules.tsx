import React, { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/tauri'
import { toast } from 'sonner'
import { useContextStore } from '../state/contextStore'
import type { InjectMethod } from '../deck/DeckWindow'
import type { InboxItem } from '../pages/InboxPage'
import { X } from 'lucide-react';
import { Icon } from './Icon';

export interface AppContextRule {
  app: string
  contextId: string
  method: InjectMethod
}

const METHODS: { value: InjectMethod; label: string }[] = [
  { value: 'paste', label: 'Paste' },
  { value: 'type', label: 'Type it out' },
  { value: 'clipboard', label: 'Copy only' },
]

/** Distinct app names seen in the Inbox, for suggestions: macOS app names must match exactly (case aside). */
export function knownApps(items: InboxItem[], rules: AppContextRule[]): string[] {
  const taken = new Set(rules.map(r => r.app.toLowerCase()))
  const seen = new Map<string, string>()
  for (const i of items) {
    const app = i.sourceApp?.trim()
    if (app && app !== 'PromptPro' && !taken.has(app.toLowerCase()) && !seen.has(app.toLowerCase())) seen.set(app.toLowerCase(), app)
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b))
}

export const AppRules: React.FC = () => {
  const { contexts, fetchContexts } = useContextStore()
  const [rules, setRules] = useState<AppContextRule[]>([])
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [app, setApp] = useState('')
  const [contextId, setContextId] = useState('default')
  const [method, setMethod] = useState<InjectMethod>('paste')

  const load = async () => {
    try {
      const [r, inbox] = await Promise.all([
        invoke<AppContextRule[]>('get_app_contexts'),
        invoke<InboxItem[]>('get_inbox', { trash: false }),
      ])
      setRules(r)
      setSuggestions(knownApps(inbox, r))
    } catch (e) {
      toast.error(`Could not load app rules: ${e}`)
    }
  }

  useEffect(() => {
    load()
    if (contexts.length === 0) fetchContexts()
  }, [])

  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await invoke('set_app_context', { input: { app, contextId, method } })
      toast.success(`${app.trim()} now uses its own context`)
      setApp('')
      await load()
    } catch (err) {
      toast.error(String(err))
    }
  }

  const remove = async (rule: AppContextRule) => {
    try {
      await invoke('delete_app_context', { app: rule.app })
      await load()
    } catch (err) {
      toast.error(String(err))
    }
  }

  const name = (id: string) => contexts.find(c => c.id === id)?.name ?? id
  const label = (m: InjectMethod) => METHODS.find(x => x.value === m)?.label ?? m

  return (
    <div>
      <p className="text-xs text-secondary">
        When this app is in front, the Command Deck lists that context’s prompts first, and the Deck, prompt hotkeys and
        menu-bar items insert text this way.
      </p>
      <ul className="mt-2 space-y-1">
        {rules.map(r => (
          <li key={r.app} className="flex items-center gap-2 text-xs">
            <span className="truncate text-primary">{r.app}</span>
            <span className="text-muted truncate">→ {name(r.contextId)} · {label(r.method)}</span>
            <button onClick={() => remove(r)} aria-label={`Remove rule for ${r.app}`} className="ml-auto text-muted hover:text-red-500"><Icon as={X} /></button>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="mt-2 space-y-2">
        <input value={app} onChange={e => setApp(e.target.value)} list="app-rule-suggestions" placeholder="App name, e.g. Terminal"
          aria-label="App name" className="w-full px-2 py-1.5 bg-canvas text-xs text-primary rounded border border-border" />
        <datalist id="app-rule-suggestions">{suggestions.map(s => <option key={s} value={s} />)}</datalist>
        <div className="flex gap-2">
          <select value={contextId} onChange={e => setContextId(e.target.value)} aria-label="Context"
            className="flex-1 min-w-0 px-2 py-1.5 bg-canvas text-xs text-primary rounded border border-border">
            {contexts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select value={method} onChange={e => setMethod(e.target.value as InjectMethod)} aria-label="Insert method"
            className="px-2 py-1.5 bg-canvas text-xs text-primary rounded border border-border">
            {METHODS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </div>
        <button type="submit" disabled={!app.trim()} className="w-full px-2 py-1.5 rounded text-xs bg-primary-500 text-white disabled:opacity-40">
          Add rule
        </button>
      </form>
    </div>
  )
}
