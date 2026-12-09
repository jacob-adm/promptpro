import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { pastePosition, useSecurityStore } from '../state/securityStore';
import { TextInspectorModal } from '../components/TextInspectorModal';
import { toast } from 'sonner';
import { sound } from '../utils/audioFeedback';
import { copyText } from '../utils/clipboard';
import { CaseUpper, Clipboard, Eraser, FlaskConical, Inbox, Merge, NotebookPen, Package, Plus, RefreshCw, Save, Scissors, Shield, Star, Tag, Trash2, Undo2, X } from 'lucide-react';
import { Icon } from '../components/Icon';
import { ask } from '../utils/ask';
import { Tooltip } from '../components/Tooltip';
import { HelpTip } from '../components/HelpTip';
import { saveTextFile } from '../utils/saveTextFile';

export const ClipQueuePage: React.FC = () => {
  const {
    clipQueue,
    pinnedClips,
    queueMode,
    setQueueMode,
    addClipToQueue,
    popClipFromQueue,
    clearClipQueue,
    removeClipAt,
    pinClip,
    unpinClip,
    isClipPinned,
    moveClip,
    updateClipAt,
    clearPinnedClips,
    importQueue,
    pushClipboardToQueue,
    removedQueue,
    restoreClip,
    permanentlyDeleteRemovedClip,
    clearRemovedClips,
    scratchpadText,
    setScratchpadText,
    appendToScratchpad,
    clearScratchpad,
    loadWorkspace,
    // Multi-select
    selectedClipIndices,
    toggleSelectClipIndex,
    selectAllClips,
    clearSelectedClips,
    isClipSelected,
    mergeSelectedClips,
    batchDeleteSelectedClips,
    batchPinSelectedClips,
    cleanseSelectedClips,
  } = useSecurityStore();

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const [newClipText, setNewClipText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'queue' | 'pinned' | 'recycle' | 'scratchpad' | 'ignored'>('queue');
  const [scratchpadSeparator, setScratchpadSeparator] = useState<string>('\n\n');
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  
  // Text Inspector modal state
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorText, setInspectorText] = useState('');
  const [inspectingIndex, setInspectingIndex] = useState<number | null>(null);

  // Import / Export state
  const [showImportModal, setShowImportModal] = useState(false);
  const [importText, setImportText] = useState('');

  // Drag-and-Drop file staging handlers
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      let loadedCount = 0;
      for (let i = 0; i < e.dataTransfer.files.length; i++) {
        const file = e.dataTransfer.files[i];
        try {
          const text = await file.text();
          if (text && text.trim()) {
            if (activeTab === 'scratchpad') {
              appendToScratchpad(text.trim(), scratchpadSeparator);
            } else {
              addClipToQueue(text.trim(), { appName: file.name, mediaType: 'text' });
            }
            loadedCount++;
          }
        } catch (err) {
          toast.error(`Could not read file ${file.name}: ${(err as Error).message}`);
        }
      }
      if (loadedCount > 0) {
        toast.success(`Staged ${loadedCount} dropped file(s) into ${activeTab === 'scratchpad' ? 'Scratchpad' : 'Queue'}`);
      }
    }
  };

  // Save clip as file handler
  /** Saves `text` to a file the user picks; `done` is the success message. */
  const saveToFile = async (name: string, text: string, done: string) => {
    try {
      if (await saveTextFile(name, text)) toast.success(done);
    } catch (e) {
      toast.error(`Could not save the file: ${e}`);
    }
  };

  const handleSaveClipAsFile = (clipText: string, index: number) => {
    const isMarkdown = clipText.includes('# ') || clipText.includes('```');
    const ext = isMarkdown ? 'md' : 'txt';
    saveToFile(`clip-${index + 1}-${new Date().toISOString().split('T')[0]}.${ext}`, clipText, `Saved clip #${index + 1} as .${ext} file`);
  };

  const handleSaveScratchpadAsFile = () => {
    if (!scratchpadText) {
      toast.error('Scratchpad is empty');
      return;
    }
    const isMarkdown = scratchpadText.includes('# ') || scratchpadText.includes('```');
    const ext = isMarkdown ? 'md' : 'txt';
    saveToFile(`scratchpad-${new Date().toISOString().split('T')[0]}.${ext}`, scratchpadText, `Saved scratchpad as .${ext} file`);
  };

  const handleAddClip = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClipText.trim()) return;
    const ok = addClipToQueue(newClipText.trim());
    if (ok) {
      setNewClipText('');
      toast.success('Added to the queue');
    } else {
      toast.error('Clip was ignored by security shield or app/format filters');
    }
  };

  const handlePop = () => {
    const popped = popClipFromQueue();
    if (popped) {
      copyText(popped);
      toast.success('Next clip copied to the clipboard');
    } else {
      toast.error('Queue is currently empty');
    }
  };

  const handleCaptureSystemClipboard = async () => {
    try {
      const added = await pushClipboardToQueue();
      if (added) {
        toast.success('Captured system clipboard into queue head');
      } else {
        toast.error('Clipboard was empty or contained a shielded secret credential');
      }
    } catch {
      toast.error('Could not access clipboard');
    }
  };

  const handleClearQueue = async () => {
    if (await ask('Clear every clip from the queue? Cleared clips go to the Recycle Bin.')) {
      clearClipQueue();
      toast.success('Clip queue cleared');
    }
  };

  const handleClearPinned = async () => {
    if (await ask('Unpin every pinned clip?')) {
      clearPinnedClips();
      toast.success('Pinned clips cleared');
    }
  };

  // Quick transforms on a clip
  const handleQuickTransform = (
    index: number,
    clipText: string,
    transformType: 'clean_spaces' | 'strip_html' | 'title_case' | 'invert_case' | 'trim'
  ) => {
    let result = clipText;
    switch (transformType) {
      case 'clean_spaces':
        result = clipText.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
        break;
      case 'strip_html':
        result = clipText.replace(/<[^>]+>/g, '').trim();
        break;
      case 'title_case':
        result = clipText.replace(/\b\w/g, c => c.toUpperCase());
        break;
      case 'invert_case':
        result = Array.from(clipText).map(c => c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase()).join('');
        break;
      case 'trim':
        result = clipText.trim();
        break;
    }
    updateClipAt(index, result);
    toast.success(`Applied ${transformType.replace('_', ' ')} transform`);
  };

  // Open inspector for a specific clip
  const handleInspectClip = (clipText: string, index: number | null = null) => {
    setInspectorText(clipText);
    setInspectingIndex(index);
    setInspectorOpen(true);
  };

  // Inspector apply callback
  const handleInspectorApply = (transformed: string) => {
    if (inspectingIndex !== null && inspectingIndex >= 0) {
      updateClipAt(inspectingIndex, transformed);
      toast.success(`Updated clip #${inspectingIndex} with transformed text`);
    } else {
      addClipToQueue(transformed);
      toast.success('Pushed transformed clip to queue');
    }
    setInspectorOpen(false);
  };

  // Export queue
  const handleExportJson = () => {
    const data = JSON.stringify({ clipQueue, pinnedClips, exportedAt: new Date().toISOString() }, null, 2);
    saveToFile(`promptpro-clip-queue-${new Date().toISOString().split('T')[0]}.json`, data, 'Queue exported as JSON');
  };

  const handleExportText = () => {
    const content = clipQueue.join('\n\n--- [PROMPTPRO_CLIP_BREAK] ---\n\n');
    saveToFile(`promptpro-clips-${new Date().toISOString().split('T')[0]}.txt`, content, 'Queue exported as text');
  };

  // Import queue handler
  const handleImportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!importText.trim()) return;

    try {
      if (importText.trim().startsWith('{') || importText.trim().startsWith('[')) {
        const parsed = JSON.parse(importText);
        const clips = Array.isArray(parsed) ? parsed : (parsed.clipQueue || []);
        importQueue(clips);
        toast.success(`Imported ${clips.length} clips from JSON`);
      } else if (importText.includes('--- [PROMPTPRO_CLIP_BREAK] ---')) {
        const clips = importText.split('--- [PROMPTPRO_CLIP_BREAK] ---').map(s => s.trim()).filter(Boolean);
        importQueue(clips);
        toast.success(`Imported ${clips.length} clips from delimited text`);
      } else {
        const clips = importText.split('\n\n').map(s => s.trim()).filter(Boolean);
        importQueue(clips);
        toast.success(`Imported ${clips.length} newline-separated clips`);
      }
      setImportText('');
      setShowImportModal(false);
    } catch (err) {
      toast.error(`Import failed: ${(err as Error).message}`);
    }
  };

  // Keep each visible clip's index in the whole queue, so its paste position stays right while searching.
  const visibleQueue = clipQueue
    .map((clip, index) => ({ clip, index }))
    .filter(({ clip }) => !searchQuery ? true : clip.toLowerCase().includes(searchQuery.toLowerCase()));
  const filteredQueue = visibleQueue.map(v => v.clip);
  // A selection made under another search could include clips that are now hidden; batch actions must not reach them.
  useEffect(() => { clearSelectedClips(); }, [searchQuery, clearSelectedClips]);
  const allVisibleSelected = visibleQueue.length > 0 && visibleQueue.every(v => selectedClipIndices.includes(v.index));

  const filteredPinned = pinnedClips.filter(clip =>
    !searchQuery ? true : clip.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredRemoved = removedQueue.filter(item =>
    !searchQuery ? true : item.text.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleClearRecycleBin = async () => {
    if (await ask('Empty the Recycle Bin? Its clips are deleted for good.')) {
      clearRemovedClips();
      toast.success('Recycle Bin permanently cleared');
    }
  };

  const handleAppendAllToScratchpad = () => {
    if (clipQueue.length === 0) {
      toast.error('Active queue is empty');
      return;
    }
    const merged = clipQueue.join(scratchpadSeparator);
    appendToScratchpad(merged, scratchpadSeparator);
    toast.success(`Appended ${clipQueue.length} clips to Scratchpad`);
  };

  const handlePushScratchpadToQueue = () => {
    if (!scratchpadText.trim()) {
      toast.error('Scratchpad is empty');
      return;
    }
    addClipToQueue(scratchpadText.trim());
    toast.success('Pushed scratchpad text to active queue');
  };

  return (
    <div
      className="max-w-6xl mx-auto px-4 sm:px-6 py-8"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Drop Zone Highlight Overlay / Banner */}
      {isDraggingOver && (
        <div className="mb-6 p-6 rounded-2xl border-2 border-dashed border-sky-400 bg-sky-500/10 text-sky-300 flex items-center justify-center gap-3 text-sm font-semibold shadow-elevated animate-pulse">
          <span className="text-2xl"><Icon as={Inbox} /></span>
          <span>Drop files here to immediately extract text into {activeTab === 'scratchpad' ? 'Scratchpad' : 'Clip Queue'}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 mb-8">
        <div>
          <div className="flex items-center gap-2 mb-1.5 flex-wrap">
            <span className="text-xl"><Icon as={Clipboard} /></span>
            <h1 className="text-2xl font-bold text-primary">Clip queue</h1>
            <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20">
              {pinnedClips.length} Pinned
            </span>
          </div>
          <p className="text-sm text-secondary">
            Line up clips and paste them one after another. Prompts can pull from the queue with <code className="text-xs font-mono bg-canvas px-1.5 py-0.5 rounded border border-border-subtle text-primary-300">[POPCLIP]</code>.
          </p>
        </div>

        {/* Action Toolbar */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Capture System Clipboard */}
          <Tooltip content="Add what is on the clipboard now to the queue">
            <button
              onClick={handleCaptureSystemClipboard}
              className="px-3 py-1.5 bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-400 text-xs font-semibold rounded-xl border border-emerald-500/30 transition-all flex items-center gap-1.5 shadow-sm"
            >
              <span>Add clipboard</span>
            </button>
          </Tooltip>

          {/* Mode Switcher */}
          <div className="flex items-center bg-canvas p-1 rounded-xl border border-border-subtle text-xs">
            <Tooltip content="Copy next clip gives the clip you added first">
              <button
                onClick={() => setQueueMode('FIFO')}
                className={`px-2.5 py-1 rounded-lg font-medium transition-all ${queueMode === 'FIFO' ? 'bg-primary-600 text-white shadow-sm' : 'text-secondary hover:text-primary'}`}
              >
                Oldest first
              </button>
            </Tooltip>
            <Tooltip content="Copy next clip gives the clip you added last">
              <button
                onClick={() => setQueueMode('LIFO')}
                className={`px-2.5 py-1 rounded-lg font-medium transition-all ${queueMode === 'LIFO' ? 'bg-primary-600 text-white shadow-sm' : 'text-secondary hover:text-primary'}`}
              >
                Newest first
              </button>
            </Tooltip>
            <HelpTip topic="Clip order">
              Copy next clip takes one clip off the queue and copies it to the clipboard. Oldest first gives the
              clip you added first, like a line at a shop. Newest first gives the clip you added last, like a stack.
            </HelpTip>
          </div>

          {/* Pop Clip Button */}
          <Tooltip content="Copy the next clip and remove it from the queue">
            <button
              onClick={handlePop}
              disabled={clipQueue.length === 0}
              className="px-3.5 py-1.5 bg-primary-600 hover:bg-primary-500 disabled:opacity-40 disabled:pointer-events-none text-white text-xs font-semibold rounded-xl shadow-sm transition-all flex items-center gap-1.5"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 10l7-7m0 0l7 7m-7-7v18" />
              </svg>
              <span>Copy next clip</span>
            </button>
          </Tooltip>

          {/* Purge Queue */}
          <Tooltip content="Clear every clip from the queue (they go to the Recycle Bin)">
            <button
              onClick={handleClearQueue}
              disabled={clipQueue.length === 0}
              className="px-3 py-1.5 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs font-semibold rounded-xl border border-rose-500/20 transition-all flex items-center gap-1.5 disabled:opacity-40"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
              <span>Clear</span>
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Main Layout Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Form & Tools */}
        <div className="lg:col-span-4 space-y-4">
          {/* Push New Clip Form */}
          <div className="p-5 bg-surface rounded-2xl border border-border-subtle shadow-elevated">
            <h2 className="text-sm font-semibold text-primary mb-1">Add a clip</h2>
            <p className="text-xs text-secondary mb-3 leading-relaxed">
              Type or paste text to add it to the queue.
            </p>

            <form onSubmit={handleAddClip} className="space-y-3">
              <textarea
                value={newClipText}
                onChange={(e) => setNewClipText(e.target.value)}
                aria-label="Clip text"
                placeholder="Type or paste text…"
                rows={3}
                className="w-full p-3 bg-canvas text-xs font-mono text-primary rounded-xl border border-border-subtle focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none resize-y"
                required
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="flex-1 py-2 bg-primary-600 hover:bg-primary-500 text-white text-xs font-semibold rounded-xl shadow-sm transition-all"
                >
                  Add to queue
                </button>
                <Tooltip content="Clean up or transform this clip in the Text Inspector">
                  <button
                    type="button"
                    onClick={() => {
                      if (newClipText.trim()) {
                        handleInspectClip(newClipText.trim());
                      } else {
                        toast.error('Enter text before opening Inspector');
                      }
                    }}
                    className="px-3 py-2 bg-canvas hover:bg-surface-elevated text-secondary hover:text-primary text-xs font-medium rounded-xl border border-border-subtle transition-all"
                  >
                    <Icon as={FlaskConical} /> Lab
                  </button>
                </Tooltip>
              </div>
            </form>
          </div>

          {/* Import / Export Card */}
          <div className="p-5 bg-surface rounded-2xl border border-border-subtle shadow-elevated space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-primary">Import & Export</h2>
              <span className="text-[10px] text-muted">JSON or plain text</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleExportJson}
                className="p-2 bg-canvas hover:bg-surface-elevated text-xs font-medium text-secondary hover:text-primary rounded-xl border border-border-subtle transition-all text-center"
              >
                Export JSON
              </button>
              <button
                type="button"
                onClick={handleExportText}
                className="p-2 bg-canvas hover:bg-surface-elevated text-xs font-medium text-secondary hover:text-primary rounded-xl border border-border-subtle transition-all text-center"
              >
                Export TXT
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowImportModal(true)}
              className="w-full py-2 bg-primary-600/10 hover:bg-primary-600/20 text-primary-400 text-xs font-semibold rounded-xl border border-primary-500/20 transition-all text-center"
            >
              Import clips
            </button>
          </div>

          {/* Directives Syntax Cheatsheet */}
          <div className="p-5 bg-surface rounded-2xl border border-border-subtle shadow-elevated space-y-3">
            <h2 className="text-sm font-semibold text-primary">Queue codes for prompts</h2>
            <div className="space-y-2.5 text-xs text-secondary">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5">
                  <code className="text-[11px] font-mono bg-canvas px-1.5 py-0.5 rounded border border-border-subtle text-primary-300">[POPCLIP]</code>
                  <span className="text-muted">/</span>
                  <code className="text-[11px] font-mono bg-canvas px-1.5 py-0.5 rounded border border-border-subtle text-primary-300">{'{{popclip}}'}</code>
                </div>
                <p className="text-[11px] text-muted pl-1">Pastes the next clip and moves on to the one after.</p>
              </div>

              <div className="space-y-1">
                <div className="flex items-center gap-1.5">
                  <code className="text-[11px] font-mono bg-canvas px-1.5 py-0.5 rounded border border-border-subtle text-primary-300">[CLIPBOARD(n)]</code>
                  <span className="text-muted">/</span>
                  <code className="text-[11px] font-mono bg-canvas px-1.5 py-0.5 rounded border border-border-subtle text-primary-300">{'{{clip:n}}'}</code>
                </div>
                <p className="text-[11px] text-muted pl-1">Pastes the clip at position N and leaves the queue as it is.</p>
              </div>

              <div className="space-y-1">
                <code className="text-[11px] font-mono bg-canvas px-1.5 py-0.5 rounded border border-border-subtle text-amber-300">[PINNEDITEM=n]</code>
                <p className="text-[11px] text-muted pl-1">Pastes pinned clip N.</p>
              </div>

              <div className="space-y-1">
                <code className="text-[11px] font-mono bg-canvas px-1.5 py-0.5 rounded border border-border-subtle text-primary-300">[MOVECLIP=0 TO=1]</code>
                <p className="text-[11px] text-muted pl-1">Moves a clip to another position in the queue.</p>
              </div>

              <div className="space-y-1">
                <code className="text-[11px] font-mono bg-canvas px-1.5 py-0.5 rounded border border-border-subtle text-emerald-300">[PUSHCLIPBOARD] / [POPFIRST]</code>
                <p className="text-[11px] text-muted pl-1">Stack directives: pushes system clip or pops first item.</p>
              </div>

              <div className="space-y-1">
                <code className="text-[11px] font-mono bg-canvas px-1.5 py-0.5 rounded border border-border-subtle text-purple-300">[SELECTLEFT=n] / [SELECTRIGHT=n]</code>
                <p className="text-[11px] text-muted pl-1">Simulates Shift+Arrow selection repeated N times.</p>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Active Queue & Pinned Clips */}
        <div className="lg:col-span-8 space-y-4">
          {/* Tab Selector & Search */}
          <div className="p-4 bg-surface rounded-2xl border border-border-subtle shadow-elevated flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 bg-canvas p-1 rounded-xl border border-border-subtle w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setActiveTab('queue')}
                className={`flex-1 sm:flex-none px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  activeTab === 'queue'
                    ? 'bg-primary-600 text-white shadow-sm'
                    : 'text-secondary hover:text-primary'
                }`}
              >
                Active Queue ({clipQueue.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('pinned')}
                className={`flex-1 sm:flex-none px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  activeTab === 'pinned'
                    ? 'bg-amber-600 text-white shadow-sm'
                    : 'text-secondary hover:text-primary'
                }`}
              >
                <Icon as={Star} /> Pinned ({pinnedClips.length})
              </button>
              <Tooltip content="Clips you removed or cleared; restore them from here">
                <button
                  type="button"
                  onClick={() => setActiveTab('recycle')}
                  className={`flex-1 sm:flex-none px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    activeTab === 'recycle'
                      ? 'bg-rose-600 text-white shadow-sm'
                      : 'text-secondary hover:text-primary'
                  }`}
                >
                  <Icon as={Trash2} /> Recycle Bin ({removedQueue.length})
                </button>
              </Tooltip>
              <Tooltip content="Build text from several clips">
                <button
                  type="button"
                  onClick={() => setActiveTab('scratchpad')}
                  className={`flex-1 sm:flex-none px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    activeTab === 'scratchpad'
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-secondary hover:text-primary'
                  }`}
                >
                  <Icon as={NotebookPen} /> Scratchpad {scratchpadText ? `(${scratchpadText.length}c)` : ''}
                </button>
              </Tooltip>
              <Tooltip content="Apps whose copies are never captured">
                <button
                  type="button"
                  onClick={() => setActiveTab('ignored')}
                  className={`flex-1 sm:flex-none px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    activeTab === 'ignored'
                      ? 'bg-slate-700 text-white shadow-sm'
                      : 'text-secondary hover:text-primary'
                  }`}
                >
                  <Icon as={Shield} /> Privacy filters
                </button>
              </Tooltip>
            </div>

            {/* Search filter input */}
            <div className="relative w-full sm:w-64">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search clips"
                placeholder="Search clips..."
                className="w-full pl-8 pr-3 py-1.5 bg-canvas text-xs text-primary rounded-xl border border-border-subtle focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none"
              />
              <svg className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-muted pointer-events-none" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </div>
          </div>

          {/* TAB 1: Active Queue Display */}
          {activeTab === 'queue' && (
            <div className="p-5 bg-surface rounded-2xl border border-border-subtle shadow-elevated">
              <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-primary">Queue</h2>
                  <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-primary-500/10 text-primary-400 border border-primary-500/20">
                    {filteredQueue.length} {filteredQueue.length === 1 ? 'item' : 'items'}
                  </span>
                </div>
                
                <div className="flex items-center gap-2">
                  {filteredQueue.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (allVisibleSelected) {
                          clearSelectedClips();
                        } else {
                          selectAllClips(visibleQueue.map(v => v.index));
                        }
                        sound.play('click');
                      }}
                      className="text-xs text-secondary hover:text-primary transition-colors underline"
                    >
                      {allVisibleSelected ? 'Deselect All' : 'Select All'}
                    </button>
                  )}
                  <span className="text-xs text-muted">
                    {queueMode === 'FIFO' ? 'Oldest first: the bottom clip is pasted next' : 'Newest first: the top clip is pasted next'}
                  </span>
                </div>
              </div>

              {/* Multi-select toolbar */}
              {selectedClipIndices.length > 0 && (
                <div className="mb-4 p-3 bg-gradient-to-r from-primary-950/40 via-surface-elevated to-indigo-950/40 rounded-xl border border-primary-500/40 shadow-glow-primary/20 flex flex-wrap items-center justify-between gap-3 animate-in fade-in slide-in-from-top-2 duration-150">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-primary-400 animate-pulse" />
                    <span className="text-xs font-bold text-primary">
                      {selectedClipIndices.length} {selectedClipIndices.length === 1 ? 'clip' : 'clips'} selected
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {/* Merge Newlines */}
                    <Tooltip content="Join the selected clips, one per line">
                      <button
                        type="button"
                        onClick={() => {
                          const merged = mergeSelectedClips({ mode: 'newline', pushToQueue: true });
                          copyText(merged);
                          sound.play('pop');
                          toast.success(`Merged ${selectedClipIndices.length} clips with newlines`);
                        }}
                        className="px-2.5 py-1 text-xs font-medium rounded-lg bg-primary-600 hover:bg-primary-500 text-white shadow-sm transition-all flex items-center gap-1"
                      >
                        <span><Icon as={Merge} /> Merge (\n)</span>
                      </button>
                    </Tooltip>

                    {/* Merge Comma */}
                    <Tooltip content="Join the selected clips with commas">
                      <button
                        type="button"
                        onClick={() => {
                          const merged = mergeSelectedClips({ mode: 'comma', pushToQueue: true });
                          copyText(merged);
                          sound.play('pop');
                          toast.success(`Merged ${selectedClipIndices.length} clips with commas`);
                        }}
                        className="px-2.5 py-1 text-xs font-medium rounded-lg bg-surface hover:bg-surface-elevated text-primary border border-border-subtle transition-all flex items-center gap-1"
                      >
                        <span>Merge (,)</span>
                      </button>
                    </Tooltip>

                    {/* Merge JSON Array */}
                    <Tooltip content="Join the selected clips as a JSON array">
                      <button
                        type="button"
                        onClick={() => {
                          const merged = mergeSelectedClips({ mode: 'json', pushToQueue: true });
                          copyText(merged);
                          sound.play('pop');
                          toast.success(`Merged ${selectedClipIndices.length} clips as JSON array`);
                        }}
                        className="px-2.5 py-1 text-xs font-medium rounded-lg bg-surface hover:bg-surface-elevated text-primary border border-border-subtle transition-all flex items-center gap-1"
                      >
                        <span><Icon as={Package} /> JSON Array</span>
                      </button>
                    </Tooltip>

                    {/* Cleanse */}
                    <Tooltip content="Trim spaces and blank lines in the selected clips">
                      <button
                        type="button"
                        onClick={() => {
                          cleanseSelectedClips();
                          sound.play('copy');
                          toast.success('Cleaned up whitespace and line breaks on selected clips');
                        }}
                        className="px-2.5 py-1 text-xs font-medium rounded-lg bg-surface hover:bg-surface-elevated text-secondary hover:text-primary border border-border-subtle transition-all flex items-center gap-1"
                      >
                        <span><Icon as={Eraser} /> Cleanse</span>
                      </button>
                    </Tooltip>

                    {/* Batch Pin */}
                    <Tooltip content="Pin all selected clips">
                      <button
                        type="button"
                        onClick={() => {
                          const count = batchPinSelectedClips();
                          sound.play('macro');
                          toast.success(`Pinned ${count} clips`);
                        }}
                        className="px-2.5 py-1 text-xs font-medium rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 transition-all flex items-center gap-1"
                      >
                        <span><Icon as={Star} /> Pin All</span>
                      </button>
                    </Tooltip>

                    {/* Batch Delete */}
                    <Tooltip content="Move all selected clips to the Recycle Bin">
                      <button
                        type="button"
                        onClick={() => {
                          const count = batchDeleteSelectedClips();
                          sound.play('purge');
                          toast.success(`Moved ${count} clips to Recycle Bin`);
                        }}
                        className="px-2.5 py-1 text-xs font-medium rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 transition-all flex items-center gap-1"
                      >
                        <span><Icon as={Trash2} /> Delete All</span>
                      </button>
                    </Tooltip>

                    {/* Clear selection */}
                    <Tooltip content="Stop selecting" isName>
                      <button
                        type="button"
                        onClick={() => {
                          clearSelectedClips();
                          sound.play('click');
                        }}
                        className="p-1 rounded-lg text-muted hover:text-primary transition-colors ml-1"
                      >
                        <Icon as={X} />
                      </button>
                    </Tooltip>
                  </div>
                </div>
              )}

              {filteredQueue.length === 0 ? (
                <div className="py-16 text-center text-muted text-xs border border-dashed border-border-subtle rounded-xl">
                  {searchQuery ? 'No clips matching search query.' : 'The multi-clip queue is empty. Push new items or capture from clipboard.'}
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredQueue.map((clip, idx) => {
                    const at = visibleQueue[idx].index; // index in the whole queue: what store actions take
                    const position = pastePosition(at, clipQueue.length, queueMode);
                    const pinned = isClipPinned(clip);
                    const selected = isClipSelected(at);
                    return (
                      <div
                        key={at}
                        className={`p-4 bg-canvas rounded-xl border transition-all group relative ${
                          selected
                            ? 'border-primary-500/80 bg-primary-500/5 shadow-glow-primary/20 ring-1 ring-primary-500/50'
                            : 'border-border-subtle hover:border-border-prominent'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
                          <div className="flex items-center gap-2">
                            {/* Card Selection Checkbox */}
                            <Tooltip content={selected ? 'Deselect clip' : 'Select clip'} isName>
                              <button
                                type="button"
                                onClick={() => {
                                  toggleSelectClipIndex(at);
                                  sound.play('click');
                                }}
                                className={`w-4 h-4 rounded border transition-all flex items-center justify-center ${
                                  selected
                                    ? 'bg-primary-600 border-primary-500 text-white'
                                    : 'border-border-subtle hover:border-primary-400 bg-surface'
                                }`}
                              >
                                {selected && (
                                  <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                                  </svg>
                                )}
                              </button>
                            </Tooltip>

                            <span className="w-5 h-5 rounded-full bg-primary-600/15 text-primary-400 text-[11px] font-mono font-bold flex items-center justify-center border border-primary-500/30">
                              {at + 1}
                            </span>
                            <span className="text-xs font-mono text-secondary">
                              {position === 0 ? 'Next to paste' : `Position ${position + 1}`}
                            </span>
                            {pinned && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 flex items-center gap-1">
                                <Icon as={Star} /> Pinned
                              </span>
                            )}
                          </div>

                          {/* Action Toolbar on each card */}
                          <div className="flex items-center gap-1">
                            {/* Move Up */}
                            <Tooltip content="Move up" isName>
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveClip(at, visibleQueue[idx - 1].index)}
                                className="p-1 rounded text-muted hover:text-primary disabled:opacity-20 transition-colors"
                              >
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
                                </svg>
                              </button>
                            </Tooltip>

                            {/* Move Down */}
                            <Tooltip content="Move down" isName>
                              <button
                                type="button"
                                disabled={idx === filteredQueue.length - 1}
                                onClick={() => moveClip(at, visibleQueue[idx + 1].index)}
                                className="p-1 rounded text-muted hover:text-primary disabled:opacity-20 transition-colors"
                              >
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                                </svg>
                              </button>
                            </Tooltip>

                            {/* Pin / Unpin */}
                            <Tooltip content={pinned ? 'Unpin clip' : 'Pin clip'} isName>
                              <button
                                type="button"
                                onClick={() => {
                                  if (pinned) {
                                    unpinClip(clip);
                                    toast.success('Clip unpinned');
                                  } else {
                                    pinClip(clip);
                                    toast.success('Clip pinned to permanent storage');
                                  }
                                }}
                                className={`p-1 rounded transition-colors ${
                                  pinned ? 'text-amber-400 hover:text-amber-300' : 'text-muted hover:text-amber-400'
                                }`}
                              >
                                <Icon as={Star} className={pinned ? 'fill-current' : ''} />
                              </button>
                            </Tooltip>

                            {/* Inspect in Lab */}
                            <Tooltip content="Open in the Text Inspector" isName>
                              <button
                                type="button"
                                onClick={() => handleInspectClip(clip, at)}
                                className="p-1 rounded text-muted hover:text-primary-400 transition-colors"
                              >
                                <Icon as={FlaskConical} />
                              </button>
                            </Tooltip>

                            {/* Append to Scratchpad */}
                            <Tooltip content="Add to the scratchpad" isName>
                              <button
                                type="button"
                                onClick={() => {
                                  appendToScratchpad(clip, scratchpadSeparator);
                                  toast.success(`Appended clip #${at} to Scratchpad`);
                                }}
                                className="p-1 rounded text-muted hover:text-indigo-400 transition-colors"
                              >
                                <span className="text-xs"><Icon as={NotebookPen} /></span>
                              </button>
                            </Tooltip>

                            {/* Copy */}
                            <Tooltip content="Copy to clipboard" isName>
                              <button
                                type="button"
                                onClick={() => {
                                  copyText(clip);
                                  toast.success(`Clip #${at} copied to clipboard`);
                                }}
                                className="p-1 rounded text-muted hover:text-primary transition-colors"
                              >
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                                </svg>
                              </button>
                            </Tooltip>

                            {/* Save As File */}
                            <Tooltip content="Save as a file" isName>
                              <button
                                type="button"
                                onClick={() => handleSaveClipAsFile(clip, at)}
                                className="p-1 rounded text-muted hover:text-sky-400 transition-colors"
                              >
                                <span className="text-xs"><Icon as={Save} /></span>
                              </button>
                            </Tooltip>

                            {/* Remove */}
                            <Tooltip content="Move to the Recycle Bin" isName>
                              <button
                                type="button"
                                onClick={() => {
                                  removeClipAt(at);
                                  toast.info('Moved clip to Recycle Bin');
                                }}
                                className="p-1 rounded text-muted hover:text-rose-400 transition-colors"
                              >
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                </svg>
                              </button>
                            </Tooltip>
                          </div>
                        </div>

                        {/* Text preview */}
                        <pre className="text-xs font-mono text-primary whitespace-pre-wrap line-clamp-3 bg-surface p-2.5 rounded-lg border border-border-subtle mb-2.5">
                          {clip}
                        </pre>

                        {/* Inline Quick Transforms Bar */}
                        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-border-subtle/50 text-[11px]">
                          <span className="text-muted text-[10px] mr-1">Quick:</span>
                          <Tooltip content="Collapse extra spaces and blank lines">
                            <button
                              type="button"
                              onClick={() => handleQuickTransform(at, clip, 'clean_spaces')}
                              className="px-2 py-0.5 bg-surface hover:bg-surface-elevated text-secondary hover:text-primary rounded border border-border-subtle transition-all"
                            >
                              <Icon as={Eraser} /> Clean Spaces
                            </button>
                          </Tooltip>
                          <Tooltip content="Remove HTML and XML tags">
                            <button
                              type="button"
                              onClick={() => handleQuickTransform(at, clip, 'strip_html')}
                              className="px-2 py-0.5 bg-surface hover:bg-surface-elevated text-secondary hover:text-primary rounded border border-border-subtle transition-all"
                            >
                              <Icon as={Tag} /> Strip HTML
                            </button>
                          </Tooltip>
                          <Tooltip content="Capitalize each word">
                            <button
                              type="button"
                              onClick={() => handleQuickTransform(at, clip, 'title_case')}
                              className="px-2 py-0.5 bg-surface hover:bg-surface-elevated text-secondary hover:text-primary rounded border border-border-subtle transition-all"
                            >
                              <Icon as={CaseUpper} /> Title Case
                            </button>
                          </Tooltip>
                          <Tooltip content="Swap lowercase and uppercase">
                            <button
                              type="button"
                              onClick={() => handleQuickTransform(at, clip, 'invert_case')}
                              className="px-2 py-0.5 bg-surface hover:bg-surface-elevated text-secondary hover:text-primary rounded border border-border-subtle transition-all"
                            >
                              <Icon as={RefreshCw} /> Invert Case
                            </button>
                          </Tooltip>
                          <Tooltip content="Trim spaces at the start and end">
                            <button
                              type="button"
                              onClick={() => handleQuickTransform(at, clip, 'trim')}
                              className="px-2 py-0.5 bg-surface hover:bg-surface-elevated text-secondary hover:text-primary rounded border border-border-subtle transition-all"
                            >
                              <Icon as={Scissors} /> Trim
                            </button>
                          </Tooltip>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Pinned Clips Display */}
          {activeTab === 'pinned' && (
            <div className="p-5 bg-surface rounded-2xl border border-border-subtle shadow-elevated">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-primary">Permanent Pinned Clips</h2>
                  <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20">
                    {filteredPinned.length} {filteredPinned.length === 1 ? 'item' : 'items'}
                  </span>
                </div>
                {pinnedClips.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearPinned}
                    className="text-xs text-rose-400 hover:text-rose-300 font-medium transition-colors"
                  >
                    Clear All Pinned
                  </button>
                )}
              </div>

              {filteredPinned.length === 0 ? (
                <div className="py-16 text-center text-muted text-xs border border-dashed border-border-subtle rounded-xl">
                  {searchQuery ? 'No pinned clips matching search query.' : 'No pinned clips yet. Use the star on any clip card to pin it.'}
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredPinned.map((clip, idx) => (
                    <div
                      key={idx}
                      className="p-4 bg-canvas rounded-xl border border-amber-500/20 hover:border-amber-500/40 transition-all group"
                    >
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-2">
                          <span className="text-amber-400 font-bold text-xs"><Icon as={Star} /></span>
                          <span className="text-xs font-mono text-secondary">
                            Directive: <code className="text-amber-300 font-mono">[PINNEDITEM={pinnedClips.indexOf(clip)}]</code>
                          </span>
                        </div>

                        <div className="flex items-center gap-1">
                          <Tooltip content="Put this pinned clip back in the queue">
                            <button
                              type="button"
                              onClick={() => {
                                addClipToQueue(clip);
                                toast.success('Pushed pinned clip to active queue top');
                              }}
                              className="px-2 py-1 bg-surface hover:bg-surface-elevated text-secondary hover:text-primary rounded text-xs transition-colors"
                            >
                              <Icon as={Plus} /> Push to Queue
                            </button>
                          </Tooltip>
                          <Tooltip content="Open in the Text Inspector" isName>
                            <button
                              type="button"
                              onClick={() => handleInspectClip(clip)}
                              className="p-1 rounded text-muted hover:text-primary-400 transition-colors"
                            >
                              <Icon as={FlaskConical} />
                            </button>
                          </Tooltip>
                          <Tooltip content="Copy to clipboard" isName>
                            <button
                              type="button"
                              onClick={() => {
                                copyText(clip);
                                toast.success('Copied pinned clip to clipboard');
                              }}
                              className="p-1 rounded text-muted hover:text-primary transition-colors"
                            >
                              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                              </svg>
                            </button>
                          </Tooltip>
                          <Tooltip content="Save as a file" isName>
                            <button
                              type="button"
                              onClick={() => handleSaveClipAsFile(clip, pinnedClips.indexOf(clip))}
                              className="p-1 rounded text-muted hover:text-sky-400 transition-colors"
                            >
                              <span className="text-xs"><Icon as={Save} /></span>
                            </button>
                          </Tooltip>
                          <Tooltip content="Unpin" isName>
                            <button
                              type="button"
                              onClick={() => {
                                unpinClip(clip);
                                toast.success('Unpinned clip');
                              }}
                              className="p-1 rounded text-muted hover:text-rose-400 transition-colors"
                            >
                              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                              </svg>
                            </button>
                          </Tooltip>
                        </div>
                      </div>

                      <pre className="text-xs font-mono text-primary whitespace-pre-wrap line-clamp-3 bg-surface p-2.5 rounded-lg border border-border-subtle">
                        {clip}
                      </pre>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: Removed Clips Recycle Bin Display */}
          {activeTab === 'recycle' && (
            <div className="p-5 bg-surface rounded-2xl border border-border-subtle shadow-elevated">
              <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-primary">Removed Clips Recycle Bin</h2>
                  <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-400 border border-rose-500/20">
                    {filteredRemoved.length} {filteredRemoved.length === 1 ? 'item' : 'items'}
                  </span>
                </div>
                {removedQueue.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearRecycleBin}
                    className="text-xs px-2.5 py-1 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 font-medium rounded-lg border border-rose-500/20 transition-all flex items-center gap-1.5"
                  >
                    <span><Icon as={Trash2} /></span>
                    <span>Empty Recycle Bin</span>
                  </button>
                )}
              </div>

              <p className="text-xs text-secondary mb-4 leading-relaxed">
                Clips you remove or clear are kept here so you can restore them.
              </p>

              {filteredRemoved.length === 0 ? (
                <div className="py-16 text-center text-muted text-xs border border-dashed border-border-subtle rounded-xl">
                  {searchQuery ? 'No removed clips matching search query.' : 'Recycle Bin is empty. Deleted clips will appear here.'}
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredRemoved.map((item, idx) => (
                    <div
                      key={item.id || idx}
                      className="p-3.5 bg-canvas rounded-xl border border-border-subtle/80 hover:border-border transition-all"
                    >
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-surface-elevated text-secondary border border-border-subtle">
                            #{idx}
                          </span>
                          <span className="text-[10px] text-muted font-mono">
                            Removed: {new Date(item.removedAt).toLocaleTimeString()}
                          </span>
                          <span className="text-[10px] font-mono text-muted">
                            {item.text.length} chars
                          </span>
                        </div>

                        {/* Action buttons */}
                        <div className="flex items-center gap-1">
                          {/* Restore */}
                          <Tooltip content="Put this clip back in the queue">
                            <button
                              type="button"
                              onClick={() => {
                                restoreClip(item.id);
                                toast.success('Restored clip to active queue');
                              }}
                              className="px-2 py-1 text-xs font-medium rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/20 transition-all flex items-center gap-1"
                            >
                              <span><Icon as={Undo2} /></span>
                              <span>Restore</span>
                            </button>
                          </Tooltip>

                          {/* Copy */}
                          <Tooltip content="Copy to clipboard" isName>
                            <button
                              type="button"
                              onClick={() => {
                                copyText(item.text);
                                toast.success('Copied removed clip to clipboard');
                              }}
                              className="p-1 rounded text-muted hover:text-primary transition-colors"
                            >
                              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                              </svg>
                            </button>
                          </Tooltip>

                          {/* Inspect */}
                          <Tooltip content="Open in the Text Inspector" isName>
                            <button
                              type="button"
                              onClick={() => handleInspectClip(item.text, null)}
                              className="p-1 rounded text-muted hover:text-primary-400 transition-colors"
                            >
                              <Icon as={FlaskConical} />
                            </button>
                          </Tooltip>

                          {/* Permanently Delete */}
                          <Tooltip content="Delete forever. It cannot be restored">
                            <button
                              type="button"
                              onClick={async () => {
                                if (!(await ask('Delete this clip for good? It cannot be restored.'))) return;
                                permanentlyDeleteRemovedClip(item.id);
                                toast.success('Permanently deleted clip');
                              }}
                              className="p-1 rounded text-muted hover:text-rose-400 transition-colors"
                              aria-label="Delete forever"
                            >
                              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                              </svg>
                            </button>
                          </Tooltip>
                        </div>
                      </div>

                      <pre className="text-xs font-mono text-primary whitespace-pre-wrap line-clamp-3 bg-surface p-2.5 rounded-lg border border-border-subtle">
                        {item.text}
                      </pre>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: Scratchpad / Multi-Slot Assembly Pad */}
          {activeTab === 'scratchpad' && (
            <div className="p-5 bg-surface rounded-2xl border border-border-subtle shadow-elevated space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-primary">Scratchpad</h2>
                  <p className="text-xs text-secondary mt-0.5">
                    Stage, combine, and sanitize text snippets from your queue before sending to models.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono text-muted">
                    {scratchpadText.length} chars · {scratchpadText.trim() ? scratchpadText.trim().split(/\s+/).length : 0} words
                  </span>
                  {scratchpadText && (
                    <button
                      type="button"
                      onClick={() => {
                        clearScratchpad();
                        toast.success('Scratchpad cleared');
                      }}
                      className="text-xs text-rose-400 hover:text-rose-300 transition-colors"
                    >
                      Clear Pad
                    </button>
                  )}
                </div>
              </div>

              {/* Toolbar */}
              <div className="p-3 bg-canvas rounded-xl border border-border-subtle flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] text-muted">Separator:</span>
                  <select
                    value={scratchpadSeparator}
                    onChange={(e) => setScratchpadSeparator(e.target.value)}
                    className="px-2 py-1 bg-surface text-xs text-primary rounded-lg border border-border-subtle outline-none"
                  >
                    <option value={'\n\n'}>Double Linefeed (\n\n)</option>
                    <option value={'\n---\n'}>Markdown Divider (---)</option>
                    <option value={'\n- '}>Bullet List (- )</option>
                    <option value={', '}>Comma (, )</option>
                  </select>

                  <Tooltip content="Add every clip in the queue to the scratchpad">
                    <button
                      type="button"
                      onClick={handleAppendAllToScratchpad}
                      className="px-2.5 py-1 text-xs font-medium rounded-lg bg-surface-elevated hover:bg-primary-500/10 hover:text-primary-400 border border-border-subtle transition-all flex items-center gap-1.5"
                    >
                      <span><Icon as={Inbox} /></span>
                      <span>Append All Queue Clips</span>
                    </button>
                  </Tooltip>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      copyText(scratchpadText);
                      toast.success('Copied scratchpad text to clipboard');
                    }}
                    disabled={!scratchpadText}
                    className="px-3 py-1 text-xs font-semibold rounded-lg bg-primary-600 hover:bg-primary-500 text-white disabled:opacity-50 transition-all flex items-center gap-1"
                  >
                    <span><Icon as={Clipboard} /></span>
                    <span>Copy</span>
                  </button>

                  <button
                    type="button"
                    onClick={handlePushScratchpadToQueue}
                    disabled={!scratchpadText}
                    className="px-3 py-1 text-xs font-medium rounded-lg bg-surface-elevated hover:bg-surface text-secondary hover:text-primary border border-border-subtle disabled:opacity-50 transition-all flex items-center gap-1"
                  >
                    <span><Icon as={Inbox} /></span>
                    <span>Push to Queue</span>
                  </button>

                  <Tooltip content="Save the scratchpad as a file">
                    <button
                      type="button"
                      onClick={handleSaveScratchpadAsFile}
                      disabled={!scratchpadText}
                      className="px-3 py-1 text-xs font-medium rounded-lg bg-surface-elevated hover:bg-surface text-secondary hover:text-sky-400 border border-border-subtle disabled:opacity-50 transition-all flex items-center gap-1"
                    >
                      <span><Icon as={Save} /></span>
                      <span>Save As File</span>
                    </button>
                  </Tooltip>
                </div>
              </div>

              {/* Textarea */}
              <textarea
                value={scratchpadText}
                onChange={(e) => setScratchpadText(e.target.value)}
                placeholder="Draft or collect clips here... Use the notepad button on any queue item to add it here."
                rows={12}
                className="w-full p-4 bg-canvas text-xs font-mono text-primary rounded-xl border border-border-subtle focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none leading-relaxed resize-y"
              />
            </div>
          )}

          {/* TAB 5: Ignored Applications & Media Filters */}
          {activeTab === 'ignored' && (
            <div className="p-5 bg-surface rounded-2xl border border-border-subtle shadow-elevated space-y-2">
              <h2 className="text-sm font-semibold text-primary">Privacy filters moved to the Inbox</h2>
              <p className="text-xs text-secondary">
                Ignored apps, size limits and secret detection now apply to everything PromptPro captures. Edit them under
                Privacy filters on the Inbox page.
              </p>
              <Link to="/inbox" className="inline-block text-xs font-semibold text-primary-400 hover:underline">Open the Inbox →</Link>
            </div>
          )}
        </div>
      </div>

      {/* Text Inspector Lab Modal */}
      <TextInspectorModal
        isOpen={inspectorOpen}
        onClose={() => setInspectorOpen(false)}
        initialText={inspectorText}
        onApplyTransform={handleInspectorApply}
      />

      {/* Import Modal */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-surface p-6 rounded-2xl border border-border-subtle shadow-2xl max-w-lg w-full space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-primary">Import Clips into Queue</h3>
              <button
                onClick={() => setShowImportModal(false)}
                className="p-1 text-muted hover:text-primary rounded-lg"
              >
                <Icon as={X} />
              </button>
            </div>
            <p className="text-xs text-secondary leading-relaxed">
              Paste JSON array, PromptPro export, or double-newline separated items to bulk append to the active queue.
            </p>
            <form onSubmit={handleImportSubmit} className="space-y-3">
              <textarea
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder="Paste JSON or text items here..."
                rows={6}
                className="w-full p-3 bg-canvas text-xs font-mono text-primary rounded-xl border border-border-subtle focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none"
                required
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowImportModal(false)}
                  className="px-4 py-2 bg-canvas hover:bg-surface-elevated text-secondary hover:text-primary text-xs font-semibold rounded-xl border border-border-subtle transition-all"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-primary-600 hover:bg-primary-500 text-white text-xs font-semibold rounded-xl shadow-sm transition-all"
                >
                  Import Clips
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
