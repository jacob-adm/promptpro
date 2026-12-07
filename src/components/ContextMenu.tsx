import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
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
  const { contexts, isLoading, fetchContexts, createContext } = useContextStore();
  const [newContextName, setNewContextName] = useState('');
  const [isCreating, setIsCreating] = useState(false);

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
      toast.error('Failed to create context');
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
          return (
            <button
              key={context.id}
              type="button"
              onClick={() => {
                sound.play('click');
                onContextSelect(context.id);
              }}
              className={`w-full text-left px-3 py-2 rounded-lg text-xs font-medium transition-all flex items-center justify-between group ${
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
          );
        })}
      </div>
    </div>
  );
};