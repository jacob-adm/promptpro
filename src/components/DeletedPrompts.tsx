import React, { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/tauri';
import { toast } from 'sonner';
import { usePromptStore } from '../state/promptStore';
import { ask } from '../utils/ask';

interface DeletedPrompt {
  id: string;
  text: string;
  category: string;
  is_favorite: boolean;
  versions: number;
  deleted_at: string;
}

const BUTTON = 'shrink-0 px-2 py-1 rounded-lg text-xs font-medium bg-surface hover:bg-surface-elevated text-primary border border-border-subtle';

/** Prompts deleted in the last 30 days, folded under the list. Shows nothing when there are none. */
export const DeletedPrompts: React.FC = () => {
  const { prompts, refreshPrompts } = usePromptStore();
  const [deleted, setDeleted] = useState<DeletedPrompt[]>([]);

  const load = async () => {
    try {
      setDeleted((await invoke<DeletedPrompt[]>('get_deleted_prompts')) ?? []);
    } catch (err) {
      toast.error(`Could not read the deleted prompts: ${err}`);
    }
  };

  // The library changed, here or in the extension: a prompt may have been deleted.
  useEffect(() => {
    load();
  }, [prompts]);

  const run = async (command: string, args: Record<string, unknown>, done: string) => {
    try {
      await invoke(command, args);
      toast.success(done);
    } catch (err) {
      toast.error(String(err));
    }
    await load();
  };

  const restore = async (id: string) => {
    await run('restore_deleted_prompt', { id }, 'Prompt restored');
    await refreshPrompts();
  };

  const purge = async (id: string | null) => {
    const question = id ? 'Delete this prompt permanently? It cannot be restored.' : 'Permanently delete every prompt in this list? They cannot be restored.';
    if (await ask(question)) await run('purge_deleted_prompts', { id }, id ? 'Prompt deleted permanently' : 'Recently deleted is empty');
  };

  if (deleted.length === 0) return null;
  return (
    <details className="mt-3 pt-3 border-t border-border-subtle text-sm">
      <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wider text-secondary">
        Recently deleted ({deleted.length})
      </summary>
      <div className="mt-2 flex items-center justify-between gap-3">
        <p className="text-xs text-muted">Kept for 30 days, then deleted permanently.</p>
        <button type="button" onClick={() => purge(null)} className={BUTTON}>Empty</button>
      </div>
      <ul className="mt-2 space-y-1.5 max-h-64 overflow-y-auto">
        {deleted.map(d => (
          <li key={d.id} className="p-2 bg-canvas rounded-lg border border-border-subtle">
            <div className="text-xs text-primary font-mono truncate">{d.text}</div>
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-secondary">
                {d.category} · deleted {new Date(d.deleted_at).toLocaleDateString()}
                {d.versions > 0 ? ` · ${d.versions} earlier ${d.versions === 1 ? 'version' : 'versions'}` : ''}
              </span>
              <span className="flex gap-1.5">
                <button type="button" onClick={() => restore(d.id)} className={BUTTON}>Restore</button>
                <button type="button" onClick={() => purge(d.id)} className={BUTTON}>Delete permanently</button>
              </span>
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
};
