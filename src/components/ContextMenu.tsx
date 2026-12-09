import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Pencil, Trash2 } from 'lucide-react';
import { Tooltip } from './Tooltip';
import { ask } from '../utils/ask';
import { sound } from '../utils/audioFeedback';
import { useContextStore } from '../state/contextStore';

interface ContextMenuProps {
  selectedContextId?: string;
  onContextSelect: (contextId: string) => void;
}


export const ContextMenu: React.FC<ContextMenuProps> = ({
  selectedContextId,
  onContextSelect,
}) => {
  const { contexts, isLoading, fetchContexts, createContext, renameContext, deleteContext } = useContextStore();
  const [newContextName, setNewContextName] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

  const saveRename = async () => {
    if (!renaming) return;
    const name = renaming.name.trim();
    const before = contexts.find(c => c.id === renaming.id)?.name;
    if (!name || name === before) { setRenaming(null); return; }
    try {
      await renameContext(renaming.id, name);
      setRenaming(null);
      toast.success(`Renamed to "${name}"`);
    } catch (error) {
      toast.error(String(error));
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!(await ask(`Delete the context "${name}"? Its prompts move to Default Context.`))) return;
    try {
      const moved = await deleteContext(id);
      if (selectedContextId === id) onContextSelect('default');
      toast.success(moved ? `Deleted "${name}"; ${moved} prompt${moved === 1 ? '' : 's'} moved to Default Context` : `Deleted "${name}"`);
    } catch (error) {
      toast.error(String(error));
    }
  };

  useEffect(() => {
    fetchContexts();
  }, [fetchContexts]);

  const handleCreateContext = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newContextName.trim();
    if (!cleanName) return;

    setIsCreating(true);
    try {
      await createContext(cleanName);
      setNewContextName('');
      sound.play('pop');
      toast.success(`Context "${cleanName}" created`);
    } catch (error) {
      toast.error(String(error));
      console.error(error);
    } finally {
      setIsCreating(false);
    }
  };

  if (isLoading) {
    return (
      <div className="animate-pulse space-y-2 py-1">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-9 bg-canvas rounded-lg border border-border-subtle" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Create Context Inline Form */}
      <form onSubmit={handleCreateContext} className="flex gap-1.5">
        <input
          type="text"
          value={newContextName}
          onChange={(e) => setNewContextName(e.target.value)}
          aria-label="New context name"
          placeholder="New workspace context..."
          className="flex-1 px-2.5 py-1.5 bg-canvas text-xs text-primary rounded-lg border border-border-subtle focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none placeholder:text-muted"
          disabled={isCreating}
        />
        <button
          type="submit"
          disabled={isCreating || !newContextName.trim()}
          className="px-2.5 py-1.5 bg-primary-600 hover:bg-primary-500 disabled:opacity-40 text-white text-xs font-semibold rounded-lg shadow-sm transition-all"
        >
          Add
        </button>
      </form>

      {/* Context Pills List */}
      <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
        {contexts.map((context) => {
          const isSelected = selectedContextId === context.id;
          if (renaming?.id === context.id) {
            return (
              <input
                key={context.id}
                autoFocus
                value={renaming.name}
                aria-label={`New name for ${context.name}`}
                onChange={(e) => setRenaming({ id: context.id, name: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { e.preventDefault(); void saveRename(); }
                  if (e.key === 'Escape') { e.preventDefault(); setRenaming(null); }
                }}
                onBlur={() => void saveRename()}
                className="w-full px-3 py-2 bg-canvas text-xs text-primary rounded-lg border border-primary-500 outline-none"
              />
            );
          }
          return (
            <div key={context.id} className="flex items-center gap-1 group/row">
              <button
                type="button"
                onDoubleClick={() => context.id !== 'default' && setRenaming({ id: context.id, name: context.name })}
                onClick={() => {
                  sound.play('click');
                  onContextSelect(context.id);
                }}
                className={`flex-1 min-w-0 text-left px-3 py-2 rounded-lg text-xs font-medium transition-all flex items-center justify-between group ${
                  isSelected
                    ? 'bg-primary-500/15 text-primary-300 border border-primary-500/30 shadow-sm'
                    : 'text-secondary hover:text-primary hover:bg-surface-elevated border border-transparent'
                }`}
              >
                <div className="flex items-center gap-2 truncate">
                  <span className={`w-1.5 h-1.5 rounded-full ${isSelected ? 'bg-primary-400' : 'bg-current text-muted group-hover:text-secondary'}`} />
                  <span className="truncate">{context.name}</span>
                </div>
                {isSelected && (
                  <span className="text-[10px] text-primary-400 font-mono">active</span>
                )}
              </button>
              {context.id !== 'default' && (
                <>
                  <Tooltip content={`Rename ${context.name}`} isName>
                    <button
                      type="button"
                      onClick={() => setRenaming({ id: context.id, name: context.name })}
                      className="p-1.5 rounded-md text-muted hover:text-primary hover:bg-surface-elevated opacity-60 group-hover/row:opacity-100 focus:opacity-100"
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </Tooltip>
                  <Tooltip content={`Delete ${context.name}`} isName>
                    <button
                      type="button"
                      onClick={() => void handleDelete(context.id, context.name)}
                      className="p-1.5 rounded-md text-muted hover:text-red-400 hover:bg-surface-elevated opacity-60 group-hover/row:opacity-100 focus:opacity-100"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </Tooltip>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};