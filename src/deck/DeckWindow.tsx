import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/tauri'
import { listen } from '@tauri-apps/api/event'
import type { Prompt } from '../types/prompt'
import { filterInbox, type InboxItem } from '../pages/InboxPage'
import { InboxImage } from '../components/InboxImage'
import { Star } from 'lucide-react';
import { Icon } from '../components/Icon';
import { Tooltip } from '../components/Tooltip';

/** The start of `inject_prompt`'s error when the text holds hidden characters (see `HIDDEN_PREFIX` in deck.rs). */
const HIDDEN_PREFIX = 'hidden-characters:'

export type InjectMethod = 'paste' | 'type' | 'clipboard'

const PAGE = 8

export interface DeckTarget {
  app: string | null
  contextId: string | null
  method: InjectMethod
}

const METHOD_LABEL: Record<InjectMethod, string> = { paste: 'paste', type: 'type', clipboard: 'copy' }

/** A blank the person fills in when the prompt is used, as the app lists it (`prompt_variables`). */
export interface VariableSpec {
  name: string
  default_value?: string
  options?: string[]
}

/** The answers to send: an emptied field is left out, so its default (if any) applies. */
export function answersToSend(values: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim() !== ''))
}

/** Blanks that still need an answer: no default and nothing typed. */
export function stillBlank(specs: VariableSpec[], values: Record<string, string>): string[] {
  return specs.filter(s => s.default_value === undefined && !(values[s.name] ?? '').trim()).map(s => s.name)
}

/** A hotkey or the tray used a prompt with blanks: the Deck opens on its form (`deck_fill`). */
export interface FillRequest {
  promptId: string
  method: InjectMethod
}

/** What a prompt does beyond inserting text, asked about before its first use. */
export interface PermissionRequest {
  directives: { fileReads: string[]; fileWrites: string[]; autoSubmit: boolean; typesText?: boolean }
  /** Each file write with its resolved path; a protected one is written only once its box is ticked. */
  writes: { path: string; resolved: string | null; protected: boolean }[]
  preview: string
}

/** The frontmost app's context first (if it has a rule), then most recently used, favorites, newest edits. */
export function rankPrompts(prompts: Prompt[], query: string, contextId: string | null = null): Prompt[] {
  const q = query.trim().toLowerCase()
  const matches = q
    ? prompts.filter(p => p.text.toLowerCase().includes(q) || p.category.toLowerCase().includes(q))
    : prompts
  const key = (p: Prompt) => [p.last_used ?? '', p.is_favorite ? 1 : 0, p.updated_at] as const
  return [...matches].sort((a, b) => {
    const [la, fa, ua] = key(a)
    const [lb, fb, ub] = key(b)
    const inContext = (p: Prompt) => (contextId && p.context_id === contextId ? 1 : 0)
    return inContext(b) - inContext(a) || lb.localeCompare(la) || fb - fa || ub.localeCompare(ua)
  })
}

/** Shift+Enter's method: typing, unless the app already types, then pasting. */
export function altMethod(fallback: InjectMethod): InjectMethod {
  return fallback === 'type' ? 'paste' : 'type'
}

/** Enter uses the app's method (paste unless a rule says otherwise), Shift+Enter the other of paste/type, Alt+Enter only copies. */
export function methodFor(e: { shiftKey: boolean; altKey: boolean }, fallback: InjectMethod = 'paste'): InjectMethod {
  if (e.altKey) return 'clipboard'
  if (e.shiftKey) return altMethod(fallback)
  return fallback
}

export type DeckEntry =
  | { kind: 'prompt'; id: string; text: string; prompt: Prompt }
  | { kind: 'clip'; id: string; text: string; clip: InboxItem }

/** One list for one search: ranked prompts first, then matching Inbox clips (newest first). */
export function deckEntries(prompts: Prompt[], clips: InboxItem[], query: string, contextId: string | null = null): DeckEntry[] {
  return [
    ...rankPrompts(prompts, query, contextId).map(p => ({ kind: 'prompt' as const, id: p.id, text: p.text, prompt: p })),
    ...filterInbox(clips, query).map(c => ({ kind: 'clip' as const, id: c.id, text: c.text, clip: c })),
  ]
}

const firstLine = (text: string) => text.split('\n').find(l => l.trim())?.trim() ?? ''

export const DeckWindow: React.FC = () => {
  const [prompts, setPrompts] = useState<Prompt[]>([])
  const [clips, setClips] = useState<InboxItem[]>([])
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const [preview, setPreview] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [target, setTarget] = useState<DeckTarget>({ app: null, contextId: null, method: 'paste' })
  // A prompt with blanks asks for them before anything is inserted.
  const [filling, setFilling] = useState<{ id: string; text: string; method: InjectMethod; specs: VariableSpec[]; values: Record<string, string> } | null>(null)
  const [filled, setFilled] = useState('')
  // A prompt that reads or writes files or presses Enter by itself asks once before it runs.
  const [asking, setAsking] = useState<{ id: string; text: string; method: InjectMethod; request: PermissionRequest } | null>(null)
  const [contextName, setContextName] = useState<string | null>(null)
  // Text holding characters a reader cannot see (zero-width, bidi, tag) is shown marked before it goes in.
  const [hiddenAsk, setHiddenAsk] = useState<{ id: string; method: InjectMethod; variables: Record<string, string>; count: number; marked: string } | null>(null)
  const input = useRef<HTMLInputElement>(null)

  /** Inserts a prompt. When the backend finds hidden characters, nothing is inserted and they are shown first. */
  const send = async (id: string, method: InjectMethod, variables: Record<string, string>) => {
    try {
      await invoke('inject_prompt', { promptId: id, method, variables, hidden: 'ask' })
    } catch (e) {
      const s = String(e)
      if (!s.startsWith(HIDDEN_PREFIX)) throw e
      const found = JSON.parse(s.slice(HIDDEN_PREFIX.length)) as { count: number; marked: string }
      setHiddenAsk({ id, method, variables, ...found })
    }
  }

  const [stripAlways, setStripAlways] = useState(false)

  const sendChosen = async (hidden: 'strip' | 'asis') => {
    if (!hiddenAsk) return
    const { id, method, variables } = hiddenAsk
    setHiddenAsk(null)
    try {
      if (hidden === 'strip' && stripAlways) await invoke('set_always_strip', { source: 'deck', on: true })
      await invoke('inject_prompt', { promptId: id, method, variables, hidden })
    } catch (e) {
      setError(String(e))
    }
  }

  const stopHidden = () => { setHiddenAsk(null); input.current?.focus() }

  /** Uses an allowed prompt: asks for its blanks first, if it has any. */
  const use = async (id: string, text: string, method: InjectMethod) => {
    const specs = await invoke<VariableSpec[]>('prompt_variables', { promptId: id })
    if (specs.length) {
      setFilling({ id, text, method, specs, values: Object.fromEntries(specs.map(s => [s.name, s.default_value ?? s.options?.[0] ?? ''])) })
      return
    }
    await send(id, method, {})
  }

  /** Uses a prompt: asks about what it does beyond inserting text first, if it was not allowed before. */
  const begin = async (id: string, text: string, method: InjectMethod) => {
    const request = await invoke<PermissionRequest | null>('prompt_permission', { promptId: id })
    if (request) { setAsking({ id, text, method, request }); return }
    await use(id, text, method)
  }

  const load = useCallback(async () => {
    setFilling(null)
    setAsking(null)
    setQuery('')
    setIndex(0)
    setError(null)
    input.current?.focus()
    try {
      const [p, c, t, ctx, fill] = await Promise.all([
        invoke<Prompt[]>('get_prompts'),
        invoke<InboxItem[]>('get_inbox', { trash: false }),
        invoke<DeckTarget>('get_deck_target'),
        invoke<{ id: string; name: string }[]>('get_contexts'),
        invoke<FillRequest | null>('deck_fill'),
      ])
      setPrompts(p)
      setClips(c)
      setTarget(t)
      setContextName(ctx.find(x => x.id === t.contextId)?.name ?? null)
      const asked = fill && p.find(x => x.id === fill.promptId)
      if (fill && asked) await begin(fill.promptId, asked.text, fill.method)
    } catch (e) {
      setError(`Could not load prompts and clips: ${e}`)
    }
    // begin and use only call the app and set state, so the first render's copies stay current.
  }, [])

  useEffect(() => {
    load()
    const unlisten = listen('deck://opened', load)
    return () => { unlisten.then(f => f()) }
  }, [load])

  const shown = useMemo(() => deckEntries(prompts, clips, query, target.contextId), [prompts, clips, query, target.contextId])
  const selected = shown[Math.min(index, shown.length - 1)]

  useEffect(() => {
    if (!selected) { setPreview(''); return }
    if (selected.kind === 'clip') { setPreview(selected.text); return }
    let live = true
    invoke<string>('preview_prompt', { promptId: selected.id })
      .then(text => live && setPreview(text))
      .catch(e => live && setPreview(`Preview failed: ${e}`))
    return () => { live = false }
  }, [selected?.id])

  const close = () => invoke('hide_deck')


  const inject = async (entry: DeckEntry | undefined, method: InjectMethod) => {
    if (!entry) return
    try {
      if (entry.kind === 'prompt') await begin(entry.id, entry.text, method)
      else await invoke('paste_inbox_item', { id: entry.id, method })
    } catch (e) {
      setError(String(e))
    }
  }

  const stopAsking = () => { setAsking(null); input.current?.focus() }
  const stopFilling = () => { setFilling(null); input.current?.focus() }

  const [confirmedWrites, setConfirmedWrites] = useState<string[]>([])
  const toggleWrite = (path: string) =>
    setConfirmedWrites(list => list.includes(path) ? list.filter(p => p !== path) : [...list, path])

  const allowAndUse = async () => {
    if (!asking) return
    try {
      await invoke('allow_prompt', { promptId: asking.id, protectedPaths: confirmedWrites })
      setConfirmedWrites([])
      setAsking(null)
      await use(asking.id, asking.text, asking.method)
    } catch (e) {
      setError(String(e))
    }
  }

  // The filled text, shown under the form as it will be inserted.
  useEffect(() => {
    if (!filling) return
    let live = true
    invoke<{ text: string }>('preview_template', { text: filling.text, variables: answersToSend(filling.values), selection: null, clipboard: null })
      .then(p => live && setFilled(p.text))
      .catch(e => live && setFilled(`Preview failed: ${e}`))
    return () => { live = false }
  }, [filling])

  const insertFilled = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!filling || stillBlank(filling.specs, filling.values).length) return
    const { id, method, values } = filling
    try {
      setFilling(null)
      await send(id, method, answersToSend(values))
    } catch (err) {
      setError(String(err))
    }
  }

  const answer = (name: string, value: string) =>
    setFilling(f => f && { ...f, values: { ...f.values, [name]: value } })

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (hiddenAsk) { if (e.key === 'Escape') { e.preventDefault(); stopHidden() } return }
    if (asking) { if (e.key === 'Escape') { e.preventDefault(); stopAsking() } return }
    if (filling) { if (e.key === 'Escape') { e.preventDefault(); stopFilling() } return }
    const last = shown.length - 1
    const move = (i: number) => { e.preventDefault(); setIndex(Math.max(0, Math.min(last, i))) }
    const mod = e.metaKey || e.ctrlKey
    if (mod && /^[1-9]$/.test(e.key)) { e.preventDefault(); inject(shown[Number(e.key) - 1], target.method); return }
    switch (e.key) {
      case 'ArrowDown': return move(index + 1)
      case 'ArrowUp': return move(index - 1)
      case 'PageDown': return move(index + PAGE)
      case 'PageUp': return move(index - PAGE)
      case 'Home': if (mod) move(0); return
      case 'End': if (mod) move(last); return
      case 'Enter': e.preventDefault(); inject(selected, methodFor(e, target.method)); return
      case 'Escape': e.preventDefault(); close(); return
    }
  }

  return (
    <div className="h-screen flex flex-col bg-surface text-primary border border-border rounded-xl overflow-hidden" onKeyDown={onKeyDown}>
      {/* The Deck has no title bar: drag this strip to move it. It opens where it was left. */}
      <Tooltip content="Drag to move the Deck">
        <div data-tauri-drag-region data-testid="deck-drag-handle"
          className="h-4 shrink-0 flex items-center justify-center cursor-grab active:cursor-grabbing">
          <span data-tauri-drag-region aria-hidden="true" className="w-10 h-1 rounded-full bg-border" />
        </div>
      </Tooltip>
      <input
        ref={input}
        autoFocus
        value={query}
        onChange={e => { setQuery(e.target.value); setIndex(0) }}
        onBlur={() => { if (!asking && !filling) input.current?.focus() }}
        placeholder="Search prompts…"
        aria-label="Search prompts"
        className="px-4 py-3 bg-transparent text-base outline-none border-b border-border"
      />
      {contextName && (
        <p className="px-4 py-1.5 text-[11px] text-muted border-b border-border">
          {target.app}: <span className="text-primary">{contextName}</span> prompts first
        </p>
      )}
      {error && <p role="alert" className="px-4 py-2 text-sm text-red-500 border-b border-border">{error}</p>}
      {hiddenAsk ? (
        <div role="alertdialog" aria-labelledby="deck-hidden-title" className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 text-sm">
          <h2 id="deck-hidden-title" className="font-semibold">
            {hiddenAsk.count} hidden character{hiddenAsk.count === 1 ? '' : 's'} in this text
          </h2>
          <p className="text-secondary">You cannot see them, but a model reads them. They are shown as {'\u27E6U+\u2026\u27E7'} below.</p>
          <pre aria-label="Text with hidden characters marked" className="p-2 text-xs whitespace-pre-wrap break-words rounded border border-border">{hiddenAsk.marked}</pre>
          <label className="flex items-center gap-2 text-secondary">
            <input type="checkbox" checked={stripAlways} onChange={e => setStripAlways(e.target.checked)} />
            Always strip them in the Command Deck without asking
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" autoFocus onClick={stopHidden} className="px-3 py-1.5 rounded-lg border border-border text-secondary hover:text-primary">Cancel</button>
            <button type="button" onClick={() => sendChosen('asis')} className="px-3 py-1.5 rounded-lg border border-border text-secondary hover:text-primary">Insert as is</button>
            <button type="button" onClick={() => sendChosen('strip')} className="px-3 py-1.5 rounded-lg bg-primary-500 text-white hover:bg-primary-600">Strip and insert</button>
          </div>
        </div>
      ) : filling ? (
        <form aria-labelledby="deck-fill-title" onSubmit={insertFilled} className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 text-sm">
          <h2 id="deck-fill-title" className="font-semibold">Fill in the blanks</h2>
          {filling.specs.map((s, i) => (
            <label key={s.name} className="block space-y-1">
              <span className="text-secondary">{s.name}{s.default_value === undefined && <span className="text-muted"> (required)</span>}</span>
              {s.options?.length ? (
                <select name={s.name} autoFocus={i === 0} value={filling.values[s.name]} onChange={e => answer(s.name, e.target.value)}
                  className="w-full px-2 py-1.5 bg-canvas rounded border border-border">
                  {s.options.map(o => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : (
                <input name={s.name} autoFocus={i === 0} value={filling.values[s.name]} required={s.default_value === undefined}
                  placeholder={s.default_value} onChange={e => answer(s.name, e.target.value)}
                  className="w-full px-2 py-1.5 bg-canvas rounded border border-border outline-none" />
              )}
            </label>
          ))}
          <p className="text-secondary">It will insert:</p>
          <pre aria-label="Text it will insert" className="p-2 text-xs whitespace-pre-wrap rounded border border-border">{filled}</pre>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={stopFilling} className="px-3 py-1.5 rounded-lg border border-border text-secondary hover:text-primary">Cancel</button>
            <button type="submit" disabled={stillBlank(filling.specs, filling.values).length > 0}
              className="px-3 py-1.5 rounded-lg bg-primary-500 text-white hover:bg-primary-600 disabled:opacity-50">
              {filling.method === 'clipboard' ? 'Copy' : filling.method === 'type' ? 'Type' : 'Paste'}
            </button>
          </div>
        </form>
      ) : asking ? (
        <div role="alertdialog" aria-labelledby="deck-permission-title" className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 text-sm">
          <h2 id="deck-permission-title" className="font-semibold">This prompt does more than insert text</h2>
          <ul className="list-disc pl-5 space-y-1 text-secondary">
            {asking.request.directives.fileReads.map(f => <li key={`r${f}`}>Reads the file <code>{f}</code></li>)}
            {asking.request.writes.map(w => !w.resolved ? (
              <li key={`w${w.path}`}>Would write <code>{w.path}</code>, a relative path, so it is never written</li>
            ) : !w.protected ? (
              <li key={`w${w.path}`}>Writes the file <code>{w.resolved}</code></li>
            ) : (
              <li key={`w${w.path}`}>
                Writes the file <code>{w.resolved}</code>, a hidden, startup or system location
                <label className="flex items-center gap-2 mt-1">
                  <input type="checkbox" checked={confirmedWrites.includes(w.path)} onChange={() => toggleWrite(w.path)} />
                  Allow writing to this exact path
                </label>
              </li>
            ))}
            {asking.request.directives.autoSubmit && <li>Presses Enter after inserting, so it sends at once</li>}
            {asking.request.directives.typesText && <li>Types its text key by key, so a line break in it presses Enter</li>}
          </ul>
          <p className="text-secondary">It will insert this (files shown by name, not read yet):</p>
          <pre aria-label="Text it will insert" className="p-2 text-xs whitespace-pre-wrap rounded border border-border">{asking.request.preview}</pre>
          <p className="text-[11px] text-muted">You are asked again if the prompt changes.</p>
          <div className="flex justify-end gap-2">
            <button type="button" autoFocus onClick={stopAsking} className="px-3 py-1.5 rounded-lg border border-border text-secondary hover:text-primary">Cancel</button>
            <button type="button" onClick={allowAndUse} className="px-3 py-1.5 rounded-lg bg-primary-500 text-white hover:bg-primary-600">Allow and use</button>
          </div>
        </div>
      ) : (
      <div className="flex flex-1 min-h-0">
        <ul role="listbox" aria-label="Prompts and clips" className="w-1/2 overflow-y-auto border-r border-border">
          {shown.length === 0 && <li className="px-4 py-3 text-sm text-muted">{query ? 'Nothing matches' : 'No prompts or clips yet'}</li>}
          {shown.map((p, i) => (
            <li
              key={`${p.kind}:${p.id}`}
              role="option"
              aria-selected={p === selected}
              onMouseEnter={() => setIndex(i)}
              onClick={e => inject(p, methodFor(e, target.method))}
              className={`px-4 py-2 cursor-pointer ${p === selected ? 'bg-primary-500/15' : ''}`}
            >
              <div className="flex items-center gap-2 text-sm">
                {i < 9 && <kbd className="text-[10px] text-muted w-3">{i + 1}</kbd>}
                <span className="truncate">{firstLine(p.text)}</span>
                {p.kind === 'prompt' && p.prompt.is_favorite && <span aria-label="favorite"><Icon as={Star} /></span>}
              </div>
              <div className="pl-5 text-[11px] text-muted truncate">
                {p.kind === 'prompt' ? p.prompt.category : `${p.clip.image ? 'Picture' : 'Clip'} · ${p.clip.sourceApp ?? 'unknown app'}`}
              </div>
            </li>
          ))}
        </ul>
        {selected?.kind === 'clip' && selected.clip.image
          ? <div aria-label="Preview" className="w-1/2 p-3 overflow-y-auto"><InboxImage id={selected.id} alt={selected.text} className="max-w-full rounded" /></div>
          : <pre aria-label="Preview" className="w-1/2 p-3 text-xs whitespace-pre-wrap overflow-y-auto">{preview}</pre>}
      </div>
      )}
      <footer className="px-4 py-2 text-[11px] text-muted border-t border-border">
        Enter {METHOD_LABEL[target.method]} · Shift+Enter {METHOD_LABEL[altMethod(target.method)]} · Alt+Enter copy · ⌘/Ctrl+1–9 pick · Esc close
      </footer>
    </div>
  )
}
