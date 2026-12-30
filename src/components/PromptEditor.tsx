import React, { useCallback, useEffect, useState, useMemo, useRef } from 'react';
import { clearDraft, differs, draftOver, loadDraft, saveDraft, type Draft } from '../utils/drafts';
import { usePromptStore } from '../state/promptStore';
import { useVersionStore } from '../state/versionStore';
import { useSecurityStore } from '../state/securityStore';
import { useContextStore } from '../state/contextStore';
import { VersionHistory } from './VersionHistory';
import { resolveTemplatePreview } from '../utils/templateResolver';
import { TextInspectorModal } from './TextInspectorModal';
import { toast } from 'sonner';
import { sound } from '../utils/audioFeedback';
import { HotkeyField } from '../deck/HotkeyField';
import { invoke } from '@tauri-apps/api/tauri';
import { copyText } from '../utils/clipboard';
import { Clipboard, ExternalLink } from 'lucide-react';
import { Icon } from './Icon';
import { Tooltip } from './Tooltip';
import { HelpTip } from './HelpTip';
import { findHidden, markHidden, stripHidden } from '../utils/hiddenChars';

interface PromptEditorProps {
  promptId?: string;
  onSave?: () => void;
  onClose?: () => void;
}

export const PromptEditor: React.FC<PromptEditorProps> = ({
  promptId,
  onSave,
  onClose,
}) => {
  const { prompts, createPrompt, updatePrompt } = usePromptStore();
  const selectedPrompt = useMemo(() => prompts.find(p => p.id === promptId) ?? null, [prompts, promptId]);
  const { selectedVersion, createVersion } = useVersionStore();
  const { scanForSecrets } = useSecurityStore();

  const [text, setText] = useState('');
  const [category, setCategory] = useState('Coding');
  const [contextId, setContextId] = useState('');
  // Prompts belong to a saved context; "default" always exists. Keep a prompt's own context listed even if it is gone.
  const { contexts, fetchContexts } = useContextStore();
  useEffect(() => { if (!contexts.length) fetchContexts(); }, [contexts.length, fetchContexts]);
  const contextOptions = useMemo(() => {
    const list = contexts.some(c => c.id === 'default') ? contexts : [{ id: 'default', name: 'Default Context' }, ...contexts];
    return contextId && !list.some(c => c.id === contextId) ? [...list, { id: contextId, name: contextId }] : list;
  }, [contexts, contextId]);
  const [notes, setNotes] = useState('');
  const [activeTab, setActiveTab] = useState<'editor' | 'preview'>('editor');
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [testVariables, setTestVariables] = useState<Record<string, string>>({});
  const [testSelection, setTestSelection] = useState('function calculateTotal(items) { return items.reduce((a, b) => a + b, 0); }');
  // Empty: the preview uses what is really on the clipboard, as inserting does.
  const [testClipboard, setTestClipboard] = useState('');

  // What is saved for the open prompt; null while a version is shown or the prompt is still loading.
  // Edits that differ from it are kept as a draft until they are saved.
  const baseline = useRef<Draft | null>(null);
  const baselineOf = useRef<string | undefined>();
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    // The open prompt was deleted somewhere else: what is typed from now on is still kept as a draft.
    if (!selectedVersion && promptId && !selectedPrompt && baselineOf.current === promptId) return;
    baseline.current = null;
    if (selectedVersion) {
      setText(selectedVersion.content);
      setNotes(selectedVersion.notes || '');
      return;
    }
    let saved: Draft;
    if (selectedPrompt) {
      saved = { text: selectedPrompt.text, category: selectedPrompt.category || 'Coding', contextId: selectedPrompt.context_id || '' };
    } else if (promptId) {
      return; // the prompt has not arrived in the list yet
    } else {
      saved = { text: '', category: 'Coding', contextId: '' };
      setNotes('');
    }
    const stored = loadDraft(promptId);
    const draft = stored && draftOver(stored, saved);
    const restore = draft && draft.text.trim() && differs(draft, saved) ? draft : null;
    const shown = restore ?? saved;
    setText(shown.text);
    setCategory(shown.category);
    setContextId(shown.contextId);
    baseline.current = saved;
    baselineOf.current = promptId;
    if (restore) toast.success('Restored your unsaved changes');
    else clearDraft(promptId);
    // Load when another prompt is opened (or it arrives in the list), not on every list refresh,
    // so a background refresh never overwrites what is being typed.
  }, [selectedPrompt?.id, selectedVersion, promptId]);

  // The open prompt was changed outside the editor. Each field without unsaved edits follows, so saving
  // does not put its old value back; a field with unsaved edits is left as it is, and follows once the
  // edit is undone.
  useEffect(() => {
    const before = baseline.current;
    if (!before || !selectedPrompt) return;
    const now = { text: selectedPrompt.text, category: selectedPrompt.category || 'Coding', contextId: selectedPrompt.context_id || '' };
    const follows = (shown: string, was: string, is: string) => was !== is && (shown === was || shown === is);
    const next = { ...before };
    const shown = { text, category, contextId };
    if (follows(text, before.text, now.text)) setText(shown.text = next.text = now.text);
    if (follows(category, before.category, now.category)) setCategory(shown.category = next.category = now.category);
    if (follows(contextId, before.contextId, now.contextId)) setContextId(shown.contextId = next.contextId = now.contextId);
    baseline.current = next;
    // The change outside can make the saved prompt equal to what is typed; then nothing is unsaved any more.
    if (!differs(shown, next)) clearDraft(selectedPrompt.id);
  }, [selectedPrompt?.text, selectedPrompt?.category, selectedPrompt?.context_id, text, category, contextId]);

  // Keep unsaved edits so quitting or closing the window never loses them.
  useEffect(() => {
    const saved = baseline.current;
    if (!saved) return;
    const current = { text, category, contextId };
    if (current.text.trim() && differs(current, saved)) saveDraft(promptId, { ...current, saved });
    else clearDraft(promptId);
  }, [text, category, contextId, promptId]);

  // Cmd+S or Cmd+Enter (Ctrl on other systems) saves, as the Save button does.
  const handleFormKeyDown = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if ((e.metaKey || e.ctrlKey) && (e.key.toLowerCase() === 's' || e.key === 'Enter')) {
      e.preventDefault();
      formRef.current?.requestSubmit();
    }
  };

  // Scan text for sensitive secrets
  const detectedSecrets = useMemo(() => scanForSecrets(text), [text, scanForSecrets]);

  // Which variables the template has (for the test fields). The text itself comes from the same
  // engine the Command Deck, hotkeys and extension insert with, below.
  const hidden = useMemo(() => findHidden(text), [text]);
  const preview = useMemo(() => resolveTemplatePreview(text, testVariables, { selection: testSelection }), [text, testVariables, testSelection]);

  type Resolved = { text: string; sampleClipboard: boolean; sampleSelection: boolean };
  const resolveNow = useCallback(() => invoke<Resolved>('preview_template', {
    text, variables: testVariables, selection: testSelection, clipboard: testClipboard || null,
  }), [text, testVariables, testSelection, testClipboard]);
  const [resolved, setResolved] = useState<Resolved | null>(null);
  useEffect(() => {
    if (!text.trim()) { setResolved(null); return; }
    let live = true;
    const t = setTimeout(() => {
      resolveNow().then(r => { if (live) setResolved(r); }).catch(() => { if (live) setResolved(null); });
    }, 150);
    return () => { live = false; clearTimeout(t); };
  }, [text, resolveNow]);
  // Copy resolves at the moment of the click, so it never copies a preview that is still on its way.
  const copyResolved = async () => {
    try {
      copyText((await resolveNow()).text);
      sound.play('copy');
      toast.success('Copied the filled-in prompt');
    } catch (e) {
      toast.error(`Could not resolve the prompt: ${e}`);
    }
  };
  const samples = [resolved?.sampleSelection && 'test selection', resolved?.sampleClipboard && 'test clipboard'].filter(Boolean);

  // Give each blank of the template a test value field. The state is kept as it is when every blank has one:
  // a new object would change the preview, whose blanks then run this again, and the preview would never settle.
  useEffect(() => {
    setTestVariables(prev => {
      const missing = preview.variables.filter(v => prev[v] === undefined);
      if (!missing.length) return prev;
      return { ...prev, ...Object.fromEntries(missing.map(v => [v, ''])) };
    });
  }, [preview.variables]);

  const handleInsertToken = (token: string) => {
    sound.play('click');
    setText(prev => {
      const textarea = document.getElementById('prompt-main-textarea') as HTMLTextAreaElement | null;
      if (!textarea) return prev + token;
      const start = textarea.selectionStart ?? prev.length;
      const end = textarea.selectionEnd ?? prev.length;
      const updated = prev.substring(0, start) + token + prev.substring(end);
      setTimeout(() => {
        textarea.focus();
        textarea.setSelectionRange(start + token.length, start + token.length);
      }, 0);
      return updated;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) {
      toast.error('Prompt content cannot be empty');
      return;
    }

    try {
      if (promptId) {
        await updatePrompt({
          id: promptId,
          text,
          category,
          contextId,
        });
      } else {
        await createPrompt({
          text,
          category,
          contextId,
        });
      }
      baseline.current = { text, category, contextId };
      clearDraft(promptId);
      onSave?.();
    } catch {
      // promptStore already showed the error; keep the editor open with the user's text.
    }
  };

  const handleSaveVersion = async () => {
    if (!promptId) return;
    try {
      const v = await createVersion(promptId, text, notes);
      toast.success(`Saved checkpoint v${v.version_number}`);
      setNotes('');
    } catch (error) {
      toast.error(`Failed to save version: ${error}`);
    }
  };

  return (
    <div className="h-full flex flex-col bg-surface rounded-xl border border-border-subtle overflow-hidden shadow-elevated">
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-border-subtle bg-surface-elevated/40">
        <div className="flex items-center gap-3">
          <div className="w-2.5 h-2.5 rounded-full bg-primary-500 animate-pulse-subtle" />
          <h2 className="text-base font-semibold text-primary">
            {promptId ? 'Edit prompt' : 'Create New Prompt'}
          </h2>
        </div>

        <div className="flex items-center gap-2">
          {/* Mode Switcher Tabs */}
          <div className="flex p-0.5 bg-canvas rounded-lg border border-border-subtle text-xs font-medium">
            <button
              type="button"
              onClick={() => setActiveTab('editor')}
              className={`px-3 py-1 rounded-md transition-all ${
                activeTab === 'editor'
                  ? 'bg-primary-600 text-white shadow-sm'
                  : 'text-secondary hover:text-primary'
              }`}
            >
              Template
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('preview')}
              className={`px-3 py-1 rounded-md transition-all flex items-center gap-1.5 ${
                activeTab === 'preview'
                  ? 'bg-primary-600 text-white shadow-sm'
                  : 'text-secondary hover:text-primary'
              }`}
            >
              <span>Live Preview</span>
              {preview.detectedTokens.length > 0 && (
                <span className={`${activeTab === 'preview' ? 'bg-white/15 text-white' : 'bg-indigo-400/20 text-indigo-300'} text-[10px] px-1.5 py-0.2 rounded-full`}>
                  {preview.detectedTokens.length}
                </span>
              )}
            </button>
          </div>

          {onClose && (
            <Tooltip content="Close the editor without saving" isName>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg text-secondary hover:text-primary hover:bg-canvas transition-colors"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </Tooltip>
          )}
        </div>
      </div>

      {/* Secret Warning Banner */}
      {detectedSecrets.length > 0 && (
        <div className="px-4 py-2.5 bg-rose-500/10 border-b border-rose-500/20 flex items-start gap-2.5 text-xs text-rose-400">
          <svg className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" fill="currentColor" viewBox="0 0 20 20">
            <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
          </svg>
          <div>
            <span className="font-semibold text-rose-300">This looks like a secret:</span> {detectedSecrets.map(s => s.type).join(', ')}. Prompts are stored as plain text, so leave secrets out.
          </div>
        </div>
      )}

      {/* Main Body */}
      <div className="flex-1 p-5 overflow-y-auto">
        {activeTab === 'editor' ? (
          <form ref={formRef} onSubmit={handleSubmit} onKeyDown={handleFormKeyDown} className="space-y-4">
            {/* Quick Insertion Chips */}
            <details className="group">
              <summary className="text-xs font-semibold text-secondary cursor-pointer select-none mb-1.5">
                Insert a variable or code
                <span className="ml-2 font-normal text-muted">inserted at the cursor</span>
              </summary>
              <div className="flex flex-wrap gap-1.5 p-2 bg-canvas rounded-lg border border-border-subtle max-h-28 overflow-y-auto">
                <HelpTip topic="Variables and code">
                  Each button inserts a token at the cursor. When the prompt is copied or inserted, PromptPro replaces
                  each token with its value or carries out its action. Hover or Tab to a button to see what it does.
                </HelpTip>
                <button type="button" onClick={() => handleInsertToken('{{selection}}')} className="token-badge token-badge-var hover:scale-105">
                  + {'{{selection}}'}
                </button>
                <button type="button" onClick={() => handleInsertToken('{{clipboard}}')} className="token-badge token-badge-var hover:scale-105">
                  + {'{{clipboard}}'}
                </button>
                <button type="button" onClick={() => handleInsertToken('[AUTOSUBMIT]')} className="token-badge token-badge-macro hover:scale-105">
                  + [AUTOSUBMIT]
                </button>
                <button type="button" onClick={() => handleInsertToken('[MIMIC DELAY="20"]')} className="token-badge token-badge-macro hover:scale-105">
                  + [MIMIC DELAY=&quot;20&quot;]
                </button>
                <button type="button" onClick={() => handleInsertToken('[KEYS="Tab|Space|Enter"]')} className="token-badge token-badge-macro hover:scale-105">
                  + [KEYS]
                </button>
                <button type="button" onClick={() => handleInsertToken('[URL]')} className="token-badge token-badge-var hover:scale-105">
                  + [URL]
                </button>
                <button type="button" onClick={() => handleInsertToken('[PAGETITLE]')} className="token-badge token-badge-var hover:scale-105">
                  + [PAGETITLE]
                </button>
                <button type="button" onClick={() => handleInsertToken('[DOMAIN]')} className="token-badge token-badge-var hover:scale-105">
                  + [DOMAIN]
                </button>
                <button type="button" onClick={() => handleInsertToken('[POPCLIP]')} className="token-badge token-badge-var hover:scale-105">
                  + [POPCLIP]
                </button>
                <button type="button" onClick={() => handleInsertToken('[CLIPBOARDFIND="old" REPLACE="new"]')} className="token-badge token-badge-filter hover:scale-105">
                  + [CLIPBOARDFIND]
                </button>
                <Tooltip content="Insert two tab characters">
                  <button type="button" onClick={() => handleInsertToken('[TAB=2]')} className="token-badge token-badge-macro hover:scale-105">
                    + [TAB=2]
                  </button>
                </Tooltip>
                <Tooltip content="Insert two line breaks">
                  <button type="button" onClick={() => handleInsertToken('[ENTER=2]')} className="token-badge token-badge-macro hover:scale-105">
                    + [ENTER=2]
                  </button>
                </Tooltip>
                <Tooltip content="Insert the first clip on the Pinned tab, which is number 0">
                  <button type="button" onClick={() => handleInsertToken('[PINNEDITEM=0]')} className="token-badge token-badge-macro hover:scale-105">
                    + [PINNEDITEM=0]
                  </button>
                </Tooltip>
                <Tooltip content="Use the second clip before the first, in this prompt only">
                  <button type="button" onClick={() => handleInsertToken('[MOVECLIP=2 TO=1]')} className="token-badge token-badge-macro hover:scale-105">
                    + [MOVECLIP=2 TO=1]
                  </button>
                </Tooltip>
                <Tooltip content="Put the clipboard before the first clip, in this prompt only">
                  <button type="button" onClick={() => handleInsertToken('[PUSHCLIPBOARD]')} className="token-badge token-badge-macro hover:scale-105">
                    + [PUSHCLIPBOARD]
                  </button>
                </Tooltip>
                <Tooltip content="Take the next clip off the queue and use it as the clipboard in this prompt">
                  <button type="button" onClick={() => handleInsertToken('[POPFIRST]')} className="token-badge token-badge-macro hover:scale-105">
                    + [POPFIRST]
                  </button>
                </Tooltip>
                <Tooltip content="Ask for a value when the prompt runs, with a default">
                  <button type="button" onClick={() => handleInsertToken('[PROMPT="Target Task" DEFAULT="code review"]')} className="token-badge token-badge-var hover:scale-105">
                    + [PROMPT=&quot;...&quot;]
                  </button>
                </Tooltip>
                <Tooltip content="Insert today's date in the format you give">
                  <button type="button" onClick={() => handleInsertToken('[DATE="YYYY-MM-DD"]')} className="token-badge token-badge-var hover:scale-105">
                    + [DATE=&quot;...&quot;]
                  </button>
                </Tooltip>
                <Tooltip content="Use the next clip as the clipboard in this prompt; it stays in the queue">
                  <button type="button" onClick={() => handleInsertToken('[TOCLIPBOARD=1]')} className="token-badge token-badge-macro hover:scale-105">
                    + [TOCLIPBOARD=1]
                  </button>
                </Tooltip>
                <Tooltip content="Split the clipboard at a separator and use one piece">
                  <button type="button" onClick={() => handleInsertToken('[CLIPBOARDSPLIT SEPARATOR=","][SPLITPIECE=0]')} className="token-badge token-badge-filter hover:scale-105">
                    + [CLIPBOARDSPLIT]
                  </button>
                </Tooltip>
                <Tooltip content="Add text before the clipboard contents">
                  <button type="button" onClick={() => handleInsertToken('[PREPENDCLIPBOARD="Header: "]')} className="token-badge token-badge-filter hover:scale-105">
                    + [PREPENDCLIPBOARD]
                  </button>
                </Tooltip>
                <Tooltip content="Add text after the clipboard contents">
                  <button type="button" onClick={() => handleInsertToken('[APPENDCLIPBOARD=" - Footer"]')} className="token-badge token-badge-filter hover:scale-105">
                    + [APPENDCLIPBOARD]
                  </button>
                </Tooltip>
                <button type="button" onClick={() => handleInsertToken('{{variable=defaultValue}}')} className="token-badge token-badge-var hover:scale-105">
                  + {'{{var=default}}'}
                </button>
              </div>
            </details>

            {/* Variables bar */}
            {preview.variables.length > 0 && (
              <div className="p-3 bg-gradient-to-r from-primary-950/30 via-surface to-indigo-950/30 rounded-xl border border-primary-500/30 shadow-sm space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-primary-400 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-primary-400 animate-pulse" />
                    Variables ({preview.variables.length})
                  </span>
                  <span className="text-[10px] text-muted">The preview below uses these values</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {preview.variables.map(v => (
                    <div
                      key={v}
                      className="flex items-center bg-canvas/80 border border-primary-500/40 rounded-lg overflow-hidden text-xs shadow-sm hover:border-primary-400 transition-colors"
                    >
                      <span className="px-2 py-1 bg-primary-500/15 text-primary-300 font-mono text-[11px] font-semibold border-r border-primary-500/30">
                        {`{{${v}}}`}
                      </span>
                      <input
                        type="text"
                        value={testVariables[v] || ''}
                        onChange={(e) => setTestVariables(prev => ({ ...prev, [v]: e.target.value }))}
                        placeholder="test value..."
                        className="px-2 py-1 bg-transparent text-xs text-primary placeholder:text-muted/60 outline-none w-28 font-mono"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Template Editor */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="prompt-main-textarea" className="text-xs font-semibold uppercase tracking-wider text-secondary">
                  Prompt
                </label>
                <div className="flex items-center gap-2">
                  <Tooltip content="Clean up or transform this text in the Text Inspector">
                    <button
                      type="button"
                      onClick={() => setInspectorOpen(true)}
                      className="px-2 py-0.5 rounded text-[11px] font-medium bg-primary-500/10 hover:bg-primary-500/20 text-primary-400 border border-primary-500/20 transition-all flex items-center gap-1"
                    >
                      <span>Check text</span>
                    </button>
                  </Tooltip>
                  <span className="text-[11px] text-muted font-mono">{text.length} chars</span>
                </div>
              </div>
              <textarea
                id="prompt-main-textarea"
                value={text}
                onChange={(e) => setText(e.target.value)}
                className="w-full h-56 p-3.5 bg-canvas font-mono text-sm text-primary rounded-xl border border-border-subtle focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none transition-all placeholder:text-muted resize-y"
                placeholder="Write your prompt. Add {{clipboard}} to drop in whatever you copied last."
                required
                spellCheck={false}
              />
              {hidden.length > 0 && (
                <div role="status" aria-label="Hidden characters" className="mt-2 p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-primary">
                      {hidden.length} hidden character{hidden.length === 1 ? '' : 's'} a model would read but you cannot see, marked below.
                    </p>
                    <button
                      type="button"
                      onClick={() => setText(stripHidden(text))}
                      className="shrink-0 px-2 py-0.5 rounded text-[11px] font-medium bg-amber-500/20 hover:bg-amber-500/30 text-primary border border-amber-500/40"
                    >
                      Remove them
                    </button>
                  </div>
                  <pre data-testid="hidden-marked" className="max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-secondary">{markHidden(text)}</pre>
                </div>
              )}
            </div>

            {/* Category & Context Row */}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="prompt-category" className="block text-xs font-semibold uppercase tracking-wider text-secondary mb-1">
                  Category
                </label>
                <input
                  type="text"
                  id="prompt-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3 py-2 bg-canvas text-sm text-primary rounded-lg border border-border-subtle focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none"
                  placeholder="Coding, Writing, Review..."
                  required
                />
              </div>

              <div>
                <label htmlFor="prompt-context" className="block text-xs font-semibold uppercase tracking-wider text-secondary mb-1">
                  Context
                </label>
                <select
                  id="prompt-context"
                  value={contextId || 'default'}
                  onChange={(e) => setContextId(e.target.value)}
                  className="w-full px-3 py-2 bg-canvas text-sm text-primary rounded-lg border border-border-subtle focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none"
                >
                  {contextOptions.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
            </div>

            {promptId && <HotkeyField promptId={promptId} />}

            {promptId && (
              <Tooltip content="Edit this prompt's Markdown file in your own editor; saves sync back in seconds">
                <button
                  type="button"
                  onClick={() => invoke('open_prompt_in_editor', { promptId }).catch(e => toast.error(String(e)))}
                  className="text-xs text-primary-400 hover:underline"
                >
                  Open in external editor <Icon as={ExternalLink} />
                </button>
              </Tooltip>
            )}

            {/* Version Notes if existing */}
            {promptId && (
              <div>
                <label htmlFor="prompt-notes" className="block text-xs font-semibold uppercase tracking-wider text-secondary mb-1">
                  Version Checkpoint Note (optional)
                </label>
                <input
                  type="text"
                  id="prompt-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 bg-canvas text-sm text-primary rounded-lg border border-border-subtle focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none"
                  placeholder="Summary of changes for version history..."
                />
              </div>
            )}

            {promptId && (
              <VersionHistory
                promptId={promptId}
                changedAt={selectedPrompt?.updated_at}
                onRestore={(content, n) => {
                  setText(content);
                  toast.success(`Restored v${n} in the editor. Update Prompt keeps it.`);
                }}
              />
            )}

            {/* The text as it will be pasted */}
            {text.trim() && (
              <div className="p-3.5 bg-canvas rounded-xl border border-border-subtle shadow-sm space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    <span className="text-xs font-bold uppercase tracking-wider text-secondary">
                      What gets pasted
                    </span>
                    {preview.variables.filter(v => !testVariables[v]).length > 0 ? (
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20">
                        {preview.variables.filter(v => !testVariables[v]).length} to fill in
                      </span>
                    ) : samples.length > 0 ? (
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20">
                        Uses {samples.join(' and ')}
                      </span>
                    ) : (
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                        Ready
                      </span>
                    )}
                  </div>

                  <Tooltip content="Copy the prompt with every token filled in">
                    <button
                      type="button"
                      onClick={copyResolved}
                      className="px-2.5 py-1 rounded-lg text-xs font-medium bg-surface hover:bg-surface-elevated text-primary border border-border-subtle transition-all flex items-center gap-1"
                    >
                      <span><Icon as={Clipboard} /> Copy result</span>
                    </button>
                  </Tooltip>
                </div>

                <div className="p-3 bg-surface rounded-lg border border-border-subtle font-mono text-xs text-primary max-h-36 overflow-y-auto whitespace-pre-wrap select-all">
                  {resolved?.text || <span className="text-muted italic">Nothing to show yet</span>}
                </div>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex items-center justify-between pt-2">
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="px-4 py-2 bg-primary-600 hover:bg-primary-500 active:bg-primary-700 text-white text-sm font-semibold rounded-lg shadow-sm hover:shadow transition-all flex items-center gap-2"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                  {promptId ? 'Update Prompt' : 'Create Prompt'}
                </button>

                {promptId && (
                  <button
                    type="button"
                    onClick={handleSaveVersion}
                    className="px-3.5 py-2 bg-surface hover:bg-surface-elevated text-secondary hover:text-primary text-sm font-medium rounded-lg border border-border-subtle transition-all"
                  >
                    Checkpoint Version
                  </button>
                )}
              </div>

              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3 py-2 text-sm text-secondary hover:text-primary transition-colors"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
        ) : (
          /* Live Interactive Preview Tab */
          <div className="space-y-4">
            <div className="p-3.5 bg-canvas rounded-xl border border-border-subtle">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-secondary">
                  Try your variables
                </span>
                <span className="text-[11px] text-muted">Test values live</span>
              </div>

              {preview.variables.length === 0 ? (
                <div className="text-xs text-muted italic py-1">
                  No dynamic variables detected in this template yet. Use {`{{varName}}`} or [PROMPT=&quot;...&quot;] to add some!
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  {preview.variables.map(v => (
                    <div key={v}>
                      <label className="block text-[11px] font-mono text-secondary mb-0.5">
                        {`{{${v}}}`}
                      </label>
                      <input
                        type="text"
                        value={testVariables[v] || ''}
                        onChange={(e) => setTestVariables(prev => ({ ...prev, [v]: e.target.value }))}
                        className="w-full px-2.5 py-1.5 bg-surface text-xs text-primary rounded-md border border-border-subtle outline-none focus:border-primary-500 font-mono"
                        placeholder={`Value for ${v}...`}
                      />
                    </div>
                  ))}
                </div>
              )}

              {/* Sample Selection & Clipboard overrides */}
              <div className="mt-3 pt-3 border-t border-border-subtle grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="test-selection" className="block text-[11px] font-mono text-secondary mb-0.5">
                    Test [SELECTION]
                  </label>
                  <input
                    id="test-selection"
                    type="text"
                    value={testSelection}
                    onChange={(e) => setTestSelection(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-surface text-xs text-primary rounded-md border border-border-subtle outline-none focus:border-primary-500 font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="test-clipboard" className="block text-[11px] font-mono text-secondary mb-0.5">
                    Test [CLIPBOARD]
                  </label>
                  <input
                    id="test-clipboard"
                    type="text"
                    value={testClipboard}
                    placeholder="Your clipboard"
                    onChange={(e) => setTestClipboard(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-surface text-xs text-primary rounded-md border border-border-subtle outline-none focus:border-primary-500 font-mono"
                  />
                </div>
              </div>
            </div>

            {/* Resolved Output Preview */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-semibold uppercase tracking-wider text-secondary">
                  What will be pasted
                </span>
                <button
                  type="button"
                  onClick={copyResolved}
                  className="text-xs text-primary-400 hover:text-primary-300 font-medium flex items-center gap-1"
                >
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                  </svg>
                  Copy Preview
                </button>
              </div>
              <pre className="p-4 bg-canvas text-primary font-mono text-xs rounded-xl border border-border-subtle whitespace-pre-wrap max-h-72 overflow-y-auto selection:bg-indigo-500 selection:text-white">
                {resolved?.text || <span className="text-muted italic">Type in the Template tab to view live resolution...</span>}
              </pre>
            </div>

            {/* Detected Directives Badges */}
            {preview.detectedTokens.length > 0 && (
              <div>
                <span className="block text-xs font-semibold uppercase tracking-wider text-secondary mb-1.5">
                  Special tokens ({preview.detectedTokens.length})
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {preview.detectedTokens.map((t, i) => (
                    <span
                      key={i}
                      className={`token-badge ${
                        t.category === 'macro'
                          ? 'token-badge-macro'
                          : t.category === 'security'
                          ? 'token-badge-security'
                          : t.category === 'filter'
                          ? 'token-badge-filter'
                          : 'token-badge-var'
                      }`}
                    >
                      {t.tag} <span className="opacity-70 text-[9px] font-sans">({t.description})</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Text Inspector Lab Modal */}
      <TextInspectorModal
        isOpen={inspectorOpen}
        onClose={() => setInspectorOpen(false)}
        initialText={text}
        onApplyTransform={(transformed) => {
          setText(transformed);
          setInspectorOpen(false);
          toast.success('Applied transformed template to editor');
        }}
      />
    </div>
  );
};