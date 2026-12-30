import React, { useEffect } from 'react'
import { useVersionStore } from '../state/versionStore'

interface VersionHistoryProps {
  promptId: string
  /** When the prompt was last changed: a new time loads the history again. */
  changedAt?: string
  /** Puts a checkpoint's text back in the editor; saving it is up to the user. */
  onRestore: (content: string, versionNumber: number) => void
}

/** The checkpoints and automatically kept texts of a prompt, folded under the editor, newest first. */
export const VersionHistory: React.FC<VersionHistoryProps> = ({ promptId, changedAt, onRestore }) => {
  const { versions, fetchVersions } = useVersionStore()
  useEffect(() => {
    fetchVersions(promptId)
  }, [promptId, changedAt, fetchVersions])
  const mine = versions.filter(v => v.prompt_id === promptId)

  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wider text-secondary">
        History ({mine.length})
      </summary>
      {mine.length === 0 ? (
        <p className="mt-2 text-xs text-muted">No earlier versions yet. Saving a change keeps the text it replaces; Checkpoint Version saves the text as it is now.</p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {mine.map(v => (
            <li key={v.id} className="flex items-start justify-between gap-3 p-2 bg-canvas rounded-lg border border-border-subtle">
              <div className="min-w-0">
                <div className="text-xs text-secondary">
                  v{v.version_number} · {new Date(v.timestamp).toLocaleString()}{v.notes ? ` · ${v.notes}` : ''}
                </div>
                <div className="text-xs text-primary font-mono truncate">{v.content}</div>
              </div>
              <button
                type="button"
                onClick={() => onRestore(v.content, v.version_number)}
                className="shrink-0 px-2.5 py-1 rounded-lg text-xs font-medium bg-surface hover:bg-surface-elevated text-primary border border-border-subtle"
              >
                Restore
              </button>
            </li>
          ))}
        </ul>
      )}
    </details>
  )
}
