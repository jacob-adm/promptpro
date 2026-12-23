import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ContextMenu } from '../components/ContextMenu';
import { PromptList } from '../components/PromptList';
import { PromptEditor } from '../components/PromptEditor';
import { useContextStore } from '../state/contextStore';
import { sound } from '../utils/audioFeedback';

const WIDE = '(min-width: 1024px)';

/** Prompts page: contexts, the prompt list and the editor. Clips live on the Inbox and Clip queue pages. */
export const HomePage: React.FC = () => {
  const [selectedPromptId, setSelectedPromptId] = useState<string | undefined>();
  // Deleting waits for an answer, and another prompt may be open by then.
  const selectedRef = useRef(selectedPromptId);
  selectedRef.current = selectedPromptId;
  // A new key gives a blank editor: after saving, and on New even when no prompt was selected.
  const [editorKey, setEditorKey] = useState(0);
  const freshEditor = () => {
    setSelectedPromptId(undefined);
    setEditorKey(k => k + 1);
  };
  // Contexts start open beside the list on wide windows and folded away on narrow ones.
  const [contextsOpen] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia(WIDE).matches);
  const { selectedContextId, selectContext } = useContextStore();
  // On a narrow window the editor sits below the list: bring it into view when a prompt opens.
  const editorRef = useRef<HTMLDivElement>(null);
  const showEditor = () => {
    if (typeof window.matchMedia === 'function' && window.matchMedia(WIDE).matches) return;
    requestAnimationFrame(() => editorRef.current?.scrollIntoView({ block: 'start' }));
  };

  const handleSelectPrompt = (id: string) => {
    sound.play('click');
    setSelectedPromptId(id);
    showEditor();
  };

  const handleCreateNew = () => {
    sound.play('click');
    freshEditor();
    showEditor();
  };

  // Dock menu "New Prompt" navigates here with a fresh token in the history state,
  // and the command palette with the id of the prompt to open.
  const location = useLocation();
  const { newPrompt: newPromptToken, openPrompt } = (location.state as { newPrompt?: number; openPrompt?: string } | null) ?? {};
  useEffect(() => {
    if (newPromptToken) handleCreateNew();
  }, [newPromptToken]);
  useEffect(() => {
    if (openPrompt) setSelectedPromptId(openPrompt);
  }, [location.key]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 lg:order-2 lg:h-[calc(100vh-110px)]">
          <div className="lg:h-full p-4 bg-surface rounded-xl border border-border-subtle shadow-elevated flex flex-col">
            <PromptList
              onPromptSelect={handleSelectPrompt}
              selectedPromptId={selectedPromptId}
              onCreateNew={handleCreateNew}
              onPromptDeleted={id => { if (id === selectedRef.current) freshEditor(); }}
            />
          </div>
        </div>

        <div ref={editorRef} data-testid="editor-column" className="lg:col-span-5 lg:order-3 lg:h-[calc(100vh-110px)]">
          <PromptEditor
            key={editorKey}
            promptId={selectedPromptId}
            onSave={freshEditor}
            onClose={() => setSelectedPromptId(undefined)}
          />
        </div>

        <details open={contextsOpen} className="lg:col-span-3 lg:order-1 self-start p-4 bg-surface rounded-xl border border-border-subtle shadow-elevated">
          <summary className="text-xs font-semibold uppercase tracking-wider text-secondary cursor-pointer">Contexts</summary>
          <div className="mt-3">
            <ContextMenu selectedContextId={selectedContextId} onContextSelect={selectContext} />
          </div>
        </details>
      </div>
    </div>
  );
};
