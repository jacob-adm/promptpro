import React, { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/tauri'
import { toAccelerator } from './accelerator'

interface PromptHotkey { promptId: string; accelerator: string }

/** The backend's id for the hotkey that adds the clipboard to the clip queue. */
export const CLIP_QUEUE_HOTKEY = 'clip-queue'

/** Assigns a global hotkey that pastes this prompt into whichever app has focus, or the clip queue's. */
export const HotkeyField: React.FC<{ promptId: string; label?: string }> = ({ promptId, label = 'Global hotkey' }) => {
  const [current, setCurrent] = useState<string | null>(null)
  const [recording, setRecording] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    invoke<PromptHotkey[]>('get_prompt_hotkeys')
      .then(all => setCurrent(all.find(h => h.promptId === promptId)?.accelerator ?? null))
      .catch(e => setError(`Could not load hotkey: ${e}`))
  }, [promptId])

  const save = async (accelerator: string | null) => {
    setError(null)
    try {
      await invoke('set_prompt_hotkey', { promptId, accelerator })
      setCurrent(accelerator)
    } catch (e) {
      setError(String(e))
    }
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!recording) return
    e.preventDefault()
    e.stopPropagation() // a combo with K must not open the command palette too
    if (e.key === 'Escape') { setRecording(false); return }
    const acc = toAccelerator(e)
    if (acc) { setRecording(false); save(acc) }
  }

  return (
    <div>
      <span className="block text-xs font-semibold uppercase tracking-wider text-secondary mb-1">{label}</span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          // WebKit on macOS does not focus a button that is clicked, and the keys go to what has the focus.
          onClick={e => { setError(null); setRecording(true); e.currentTarget.focus() }}
          onKeyDown={onKeyDown}
          onBlur={() => setRecording(false)}
          aria-label={`Record ${label.toLowerCase()}`}
          className="px-3 py-1.5 text-sm rounded-lg border border-border min-w-[9rem] text-left"
        >
          {recording ? 'Press a combo… (Esc cancels)' : current ?? 'None — click to set'}
        </button>
        {current && !recording && (
          <button type="button" onClick={() => save(null)} className="text-xs text-muted underline">Clear</button>
        )}
      </div>
      {error && <p role="alert" className="mt-1 text-xs text-red-500">{error}</p>}
    </div>
  )
}
