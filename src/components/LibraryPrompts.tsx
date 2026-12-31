import React, { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/tauri';
import { toast } from 'sonner';
import { useLibraryStore } from '../state/libraryStore';
import { usePromptStore } from '../state/promptStore';

interface LibraryPrompt { id: string; text: string }

const short = (text: string) => (text.length > 80 ? `${text.slice(0, 79)}…` : text);

/** The prompts in one library, with controls to add a saved prompt and remove one. */
export const LibraryPrompts: React.FC<{ libraryId: string }> = ({ libraryId }) => {
  const { prompts, fetchPrompts } = usePromptStore();
  const { libraries, addPromptToLibrary, removePromptFromLibrary } = useLibraryStore();
  const [inLibrary, setInLibrary] = useState<LibraryPrompt[]>([]);

  const load = () =>
    invoke<LibraryPrompt[]>('get_library_prompts', { libraryId })
      .then(setInLibrary)
      .catch(e => toast.error(`Could not load the library's prompts: ${e}`));

  // The list of libraries is read again when one changes outside the window, and so are its prompts.
  useEffect(() => { load(); }, [libraryId, libraries]);
  useEffect(() => { fetchPrompts().catch(() => {}); }, [libraryId]);

  const ids = new Set(inLibrary.map(p => p.id));
  const others = prompts.filter(p => !ids.has(p.id));
  const name = libraries.find(l => l.id === libraryId)?.name ?? 'Library';

  const add = async (promptId: string) => {
    if (!promptId) return;
    await addPromptToLibrary(libraryId, promptId);
    await load();
  };

  const remove = async (promptId: string) => {
    await removePromptFromLibrary(libraryId, promptId);
    await load();
  };

  return (
    <div className="bg-surface border border-border-subtle rounded-lg shadow">
      <div className="p-4 border-b border-border-subtle">
        <h2 className="text-lg font-medium text-primary">{name}</h2>
      </div>
      <div className="p-4 space-y-4">
        <select
          aria-label="Add a prompt to this library"
          value=""
          onChange={e => add(e.target.value)}
          disabled={others.length === 0}
          className="block w-full rounded-md border border-border-subtle bg-canvas text-primary px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
        >
          <option value="">{others.length ? 'Add a prompt…' : 'Every saved prompt is in this library'}</option>
          {others.map(p => (
            <option key={p.id} value={p.id}>{short(p.text)}</option>
          ))}
        </select>

        {inLibrary.length === 0 ? (
          <p className="text-sm text-secondary">No prompts in this library yet.</p>
        ) : (
          <ul aria-label="Prompts in this library" className="space-y-2">
            {inLibrary.map(p => (
              <li key={p.id} className="flex items-start justify-between gap-3 px-3 py-2 rounded-md bg-canvas text-sm text-primary">
                <span className="whitespace-pre-wrap break-words min-w-0">{short(p.text)}</span>
                <button
                  type="button"
                  aria-label={`Remove "${short(p.text)}" from this library`}
                  onClick={() => remove(p.id)}
                  className="shrink-0 text-xs text-secondary hover:text-primary"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};
