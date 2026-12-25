import React, { useCallback, useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/tauri'
import { open as openDialog } from '@tauri-apps/api/dialog'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { AppRules } from '../components/AppRules'
import { CLIP_QUEUE_HOTKEY, HotkeyField } from '../deck/HotkeyField'
import { useTooltipStore } from '../state/tooltipStore'
import { sound } from '../utils/audioFeedback'

export interface DataInfo {
  dataDir: string
  backupDir: string
  backups: { name: string; sizeBytes: number }[]
}

export interface SyncReport {
  filesWritten: number
  promptsSaved: number
  promptsDeleted: number
  filesDeleted: number
  needsPermission: number
  hidden: string[]
}

const reveal = (path: string) => invoke('reveal_path', { path }).catch(e => toast.error(String(e)))

export interface ImportReport {
  added: number
  updated: number
  unchanged: number
  contextsAdded: number
  needsPermission: number
  hidden: string[]
}

/** Said when prompts arrive that read or write files or send by themselves. */
export function describePermission(n: number): string {
  if (!n) return ''
  return `${n} prompt${n === 1 ? ' reads' : 's read'} or write${n === 1 ? 's' : ''} files or send${n === 1 ? 's' : ''} by ${n === 1 ? 'itself' : 'themselves'}; PromptPro asks before ${n === 1 ? 'its' : 'their'} first use`
}

/** Names the arriving prompts that carry hidden characters; the text is kept as it is. */
export function describeHidden(labels: string[] = []): string {
  if (!labels.length) return ''
  const shown = labels.slice(0, 3).map(l => `"${l}"`).join(', ')
  const more = labels.length > 3 ? ` and ${labels.length - 3} more` : ''
  return `${labels.length} prompt${labels.length === 1 ? ' has' : 's have'} hidden characters (${shown}${more}); PromptPro shows them before inserting`
}

/** "3 added, 1 updated, 2 already up to date" — only the parts that happened. */
export function describeImport(r: ImportReport): string {
  const parts = [
    r.added && `${r.added} added`,
    r.updated && `${r.updated} updated`,
    r.unchanged && `${r.unchanged} already up to date`,
    r.contextsAdded && `${r.contextsAdded} context${r.contextsAdded === 1 ? '' : 's'} added`,
    describePermission(r.needsPermission),
    describeHidden(r.hidden),
  ].filter(Boolean)
  return parts.length ? parts.join(', ') : 'Nothing to import'
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

/** Where text is inserted from, as the backend names them. */
export const HIDDEN_SOURCES: { source: string; label: string }[] = [
  { source: 'deck', label: 'Command Deck' },
  { source: 'hotkey', label: 'A prompt\'s own hotkey' },
  { source: 'tray', label: 'The tray menu' },
  { source: 'copy', label: 'A prompt card\'s Copy' },
]

/** Per source: strip hidden characters without asking. Off, PromptPro asks (or, with no window, refuses). */
export const AlwaysStrip: React.FC = () => {
  const [on, setOn] = useState<string[]>([])
  useEffect(() => {
    invoke<string[]>('get_always_strip').then(setOn).catch(e => toast.error(`Hidden characters: ${e}`))
  }, [])
  const toggle = (source: string, next: boolean) =>
    invoke<string[]>('set_always_strip', { source, on: next }).then(setOn).catch(e => toast.error(`Hidden characters: ${e}`))
  return (
    <div className="space-y-2">
      <p className="text-xs text-secondary">
        Zero-width, direction and tag characters cannot be seen but a model reads them. PromptPro shows them and asks before
        inserting; a hotkey, the tray and Copy have no window to ask in, so they refuse. Tick a source to strip them there without asking.
      </p>
      {HIDDEN_SOURCES.map(({ source, label }) => (
        <label key={source} className="flex items-center gap-2 text-sm text-secondary">
          <input type="checkbox" checked={on.includes(source)} onChange={e => toggle(source, e.target.checked)} />
          Always strip: {label}
        </label>
      ))}
    </div>
  )
}

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="p-4 rounded-xl border border-border bg-surface space-y-3">
    <h2 className="text-sm font-semibold text-primary">{title}</h2>
    {children}
  </section>
)

const button = 'px-3 py-1.5 rounded-lg text-xs font-medium border border-border text-primary hover:bg-surface-elevated'

export const SettingsPage: React.FC = () => {
  const [info, setInfo] = useState<DataInfo | null>(null)
  const [folder, setFolder] = useState<string | null>(null)
  const [soundsOn, setSoundsOn] = useState(!sound.getMuted())
  const tooltipsOn = useTooltipStore(s => s.hoverOn)
  const setTooltipsOn = useTooltipStore(s => s.setHoverOn)
  const toggleSounds = () => {
    const on = !sound.toggleMute()
    setSoundsOn(on)
    if (on) sound.play('click')
  }

  useEffect(() => {
    invoke<string | null>('get_prompts_folder').then(setFolder).catch(e => toast.error(`Could not read file sync: ${e}`))
  }, [])

  const chooseFolder = async (next: string | null) => {
    try {
      const report = await invoke<SyncReport | null>('set_prompts_folder', { folder: next })
      setFolder(next)
      toast.success(next && report ? `Syncing with ${next}: ${report.filesWritten} files written, ${report.promptsSaved} prompts read${[describePermission(report.needsPermission), describeHidden(report.hidden)].filter(Boolean).map(t => `. ${t}`).join('')}` : 'File sync is off')
    } catch (e) {
      toast.error(`File sync: ${e}`)
    }
  }

  const pickFolder = async () => {
    const picked = await openDialog({ directory: true, multiple: false })
    if (typeof picked === 'string') await chooseFolder(picked)
  }

  const load = useCallback(async () => {
    try {
      setInfo(await invoke<DataInfo>('get_data_info'))
    } catch (e) {
      toast.error(`Could not read the data folder: ${e}`)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const backup = async () => {
    try {
      toast.success(`Backed up to ${await invoke<string>('backup_now')}`)
      await load()
    } catch (e) {
      toast.error(`Backup failed: ${e}`)
    }
  }

  // The backend opens the save and open dialogs itself, so the interface never names a path.
  const exportAll = async () => {
    try {
      const n = await invoke<number | null>('export_prompts')
      if (n === null) return
      toast.success(`Exported ${n} prompt${n === 1 ? '' : 's'}`)
    } catch (e) {
      toast.error(`Export failed: ${e}`)
    }
  }

  const importFile = async () => {
    try {
      const report = await invoke<ImportReport | null>('import_prompts')
      if (report) toast.success(describeImport(report))
    } catch (e) {
      toast.error(`Import failed: ${e}`)
    }
  }

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 space-y-4">
      <h1 className="text-lg font-semibold text-primary">Settings</h1>

      <Section title="Your data">
        <p className="text-xs text-secondary">
          Everything is stored on this computer. A backup is made once a day and the newest 14 are kept.
        </p>
        <div className="flex flex-wrap gap-2">
          <button className={button} onClick={backup}>Back up now</button>
          <button className={button} onClick={exportAll}>Export prompts…</button>
          <button className={button} onClick={importFile}>Import prompts…</button>
          {info && <button className={button} onClick={() => reveal(info.dataDir)}>Show data folder</button>}
        </div>
        <p className="text-[11px] text-muted">
          Import adds new prompts and updates a prompt only when the file has the more recent edit. Nothing is deleted.
        </p>
        {info && (
          <details>
            <summary className="text-xs text-secondary cursor-pointer">Backups ({info.backups.length})</summary>
            <ul className="mt-2 space-y-1 text-[11px] font-mono text-muted">
              {info.backups.length === 0 && <li>None yet.</li>}
              {info.backups.map(b => <li key={b.name}>{b.name} · {formatBytes(b.sizeBytes)}</li>)}
            </ul>
            <p className="mt-2 text-[11px] text-muted break-all">{info.backupDir}</p>
          </details>
        )}
      </Section>

      <Section title="Prompts as files">
        <p className="text-xs text-secondary">
          Keep every prompt as a Markdown file in a folder you choose, for your editor, git or a synced drive. Edits on either
          side show up on the other within seconds. Deleting a file deletes its prompt, and the other way round.
        </p>
        {folder ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-mono text-primary break-all">{folder}</span>
            <button className={button} onClick={() => reveal(folder)}>Show folder</button>
            <button className={button} onClick={pickFolder}>Change…</button>
            <button className={button} onClick={() => chooseFolder(null)}>Turn off</button>
          </div>
        ) : (
          <button className={button} onClick={pickFolder}>Choose folder…</button>
        )}
      </Section>

      <Section title="Clipboard capture">
        <p className="text-xs text-secondary">
          Pause capture, and choose which apps are never captured, on the Inbox page.
        </p>
        <Link to="/inbox" className="text-xs font-semibold text-primary-400 hover:underline">Open Inbox privacy filters →</Link>
      </Section>

      <Section title="Switch by app">
        <AppRules />
      </Section>

      <Section title="Hidden characters">
        <AlwaysStrip />
      </Section>

      <Section title="Sounds">
        <label className="flex items-center gap-2 text-sm text-secondary">
          <input id="setting-sounds" type="checkbox" checked={soundsOn} onChange={toggleSounds} />
          Play a short sound when you copy, save or delete
        </label>
      </Section>

      <Section title="Tooltips">
        <label className="flex items-center gap-2 text-sm text-secondary">
          <input id="setting-tooltips" type="checkbox" checked={tooltipsOn} onChange={e => setTooltipsOn(e.target.checked)} />
          Show tooltips on hover. Tooltips on keyboard focus and the ? help buttons stay on.
        </label>
      </Section>

      <Section title="Shortcuts">
        <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-1 text-xs">
          <dt className="font-mono text-primary">⌘/Ctrl+Shift+Space</dt><dd className="text-secondary">Open the Command Deck anywhere</dd>
          <dt className="font-mono text-primary">Enter · Shift+Enter · Alt+Enter</dt><dd className="text-secondary">Insert the app’s way (paste unless a rule says type) · the other way · copy only</dd>
          <dt className="font-mono text-primary">Per prompt</dt><dd className="text-secondary">Set a global hotkey in the prompt editor</dd>
          <dt className="font-mono text-primary">Per app</dt><dd className="text-secondary">“Switch by app” above</dd>
        </dl>
        <div className="mt-4">
          <HotkeyField promptId={CLIP_QUEUE_HOTKEY} label="Add clipboard to the clip queue" />
          <p className="mt-1 text-xs text-secondary">Copy something in any app, then press this hotkey. PromptPro stays in the background, and a notification says whether the clip was added.</p>
        </div>
      </Section>
    </div>
  )
}
