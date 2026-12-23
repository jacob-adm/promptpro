import { invoke } from '@tauri-apps/api/tauri';
import { resolveTemplatePreview } from '../utils/templateResolver';
import React, { useEffect, useState, useMemo } from 'react';
import { useContextStore } from '../state/contextStore';
import { usePromptStore } from '../state/promptStore';
import { toast } from 'sonner';
import { copyText } from '../utils/clipboard';
import { Clipboard, Folder, Star, Timer, X, Zap } from 'lucide-react';
import { Icon } from './Icon';
import { ask } from '../utils/ask';
import { loadDraft } from '../utils/drafts';
import { Tooltip } from './Tooltip';
import { DeletedPrompts } from './DeletedPrompts';

interface Prompt {
  id: string;
  text: string;
  category: string;
  context_id?: string;
  is_favorite?: boolean;
  tags?: string[];
  created_at?: string;
  updated_at?: string;
}

interface PromptListProps {
  onPromptSelect: (promptId: string) => void;
  selectedPromptId?: string;
  onCreateNew?: () => void;
  onPromptDeleted?: (promptId: string) => void;
}

export const PromptList: React.FC<PromptListProps> = ({
  onPromptSelect,
  selectedPromptId,
  onCreateNew,
  onPromptDeleted,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRootCategory, setSelectedRootCategory] = useState('All');
  const [selectedSubCategory, setSelectedSubCategory] = useState<string | null>(null);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);

  // Modals state
  const [moveModalPrompt, setMoveModalPrompt] = useState<Prompt | null>(null);
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [isManageModalOpen, setIsManageModalOpen] = useState(false);
  const [renameOldCategory, setRenameOldCategory] = useState('');
  const [renameNewCategory, setRenameNewCategory] = useState('');

  const { selectedContextId } = useContextStore();
  const { prompts: allPrompts, isLoading, fetchPrompts, deletePrompt, toggleFavorite, moveCategory, renameCategory } = usePromptStore();
  // The list shows the shared store, so a prompt saved in the editor appears straight away.
  const prompts = useMemo(
    () => (selectedContextId ? allPrompts.filter(p => p.context_id === selectedContextId) : allPrompts),
    [allPrompts, selectedContextId],
  );

  useEffect(() => {
    fetchPrompts();
  }, [fetchPrompts]);


  // Derive unique categories and root categories
  const { allCategories, rootCategories, subCategoriesMap } = useMemo(() => {
    const allSet = new Set<string>();
    const rootSet = new Set<string>();
    const subMap: Record<string, Set<string>> = {};

    prompts.forEach(p => {
      const cat = p.category ? p.category.trim() : 'General';
      allSet.add(cat);

      const parts = cat.split(/[/\\]/).map(s => s.trim()).filter(Boolean);
      const root = parts[0] || 'General';
      rootSet.add(root);

      if (parts.length > 1) {
        if (!subMap[root]) subMap[root] = new Set();
        subMap[root].add(parts.slice(1).join('/'));
      }
    });

    return {
      allCategories: Array.from(allSet).sort(),
      rootCategories: ['All', 'Favorites', ...Array.from(rootSet).sort()],
      subCategoriesMap: Object.fromEntries(
        Object.entries(subMap).map(([k, set]) => [k, Array.from(set).sort()])
      ),
    };
  }, [prompts]);

  // Derive all unique tags from prompt.tags and embedded #hashtags
  const allTags = useMemo(() => {
    const set = new Set<string>();
    prompts.forEach(p => {
      if (p.tags && Array.isArray(p.tags)) {
        p.tags.forEach(t => { if (t) set.add(t.toLowerCase().replace(/^#/, '')); });
      }
      const hashMatches = p.text.match(/#([a-zA-Z0-9_-]+)/g);
      if (hashMatches) {
        hashMatches.forEach(t => set.add(t.substring(1).toLowerCase()));
      }
    });
    return Array.from(set).sort();
  }, [prompts]);

  // Available subcategories for the currently selected root category
  const activeSubCategories = useMemo(() => {
    if (selectedRootCategory === 'All' || selectedRootCategory === 'Favorites') return [];
    return subCategoriesMap[selectedRootCategory] || [];
  }, [selectedRootCategory, subCategoriesMap]);

  // Handle root category click
  const handleSelectRootCategory = (cat: string) => {
    setSelectedRootCategory(cat);
    setSelectedSubCategory(null);
  };

  // Filtered prompts
  const filteredPrompts = useMemo(() => {
    return prompts.filter(p => {
      // 1. Search Query
      const query = searchQuery.toLowerCase().trim();
      const matchesSearch = !query || 
        p.text.toLowerCase().includes(query) ||
        p.category.toLowerCase().includes(query) ||
        (p.tags && p.tags.some(t => t.toLowerCase().includes(query)));

      if (!matchesSearch) return false;

      // 2. Tag Filter
      if (selectedTag) {
        const hasTag = (p.tags && p.tags.map(t => t.toLowerCase().replace(/^#/, '')).includes(selectedTag)) ||
          p.text.toLowerCase().includes(`#${selectedTag}`);
        if (!hasTag) return false;
      }

      // 3. Category Filter
      if (selectedRootCategory === 'All') return true;
      if (selectedRootCategory === 'Favorites') return !!p.is_favorite;

      const pCat = p.category ? p.category.trim() : 'General';
      const parts = pCat.split(/[/\\]/).map(s => s.trim()).filter(Boolean);
      const pRoot = parts[0] || 'General';

      if (pRoot !== selectedRootCategory) return false;

      if (selectedSubCategory) {
        const pSub = parts.slice(1).join('/');
        return pSub === selectedSubCategory;
      }

      return true;
    });
  }, [prompts, searchQuery, selectedRootCategory, selectedSubCategory, selectedTag]);

  // Copy fills the prompt exactly as the Command Deck's copy does; "raw" copies the template as written.
  const handleCopy = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    try {
      await invoke('copy_prompt', { promptId: id });
      toast.success('Prompt copied, filled in');
    } catch (err) {
      toast.error(String(err));
    }
  };

  const handleCopyRaw = (e: React.MouseEvent, text: string) => {
    e.stopPropagation();
    copyText(text);
    toast.success('Template copied as written');
  };

  const handleToggleFav = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    try {
      await toggleFavorite(id);
      toast.success('Favorite status updated');
    } catch {
      // promptStore already reported the failure; local state stays as saved.
    }
  };

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    // Edits that were not saved stay stored with the prompt, and come back when it is restored and opened.
    const question = loadDraft(id)
      ? 'Delete this prompt? It has unsaved changes. You can restore it from Recently deleted for 30 days, and your changes come back when you open it.'
      : 'Delete this prompt? You can restore it from Recently deleted for 30 days.';
    if (!(await ask(question))) return;
    try {
      await deletePrompt(id);
      onPromptDeleted?.(id);
      toast.success('Prompt deleted');
    } catch {
      // promptStore already reported the failure; the prompt stays listed.
    }
  };

  const handleOpenMoveModal = (e: React.MouseEvent, prompt: Prompt) => {
    e.stopPropagation();
    setMoveModalPrompt(prompt);
    setNewCategoryInput(prompt.category || 'General');
  };

  const handleConfirmMove = async () => {
    if (!moveModalPrompt || !newCategoryInput.trim()) return;
    const targetCategory = newCategoryInput.trim();
    try {
      await moveCategory(moveModalPrompt.id, targetCategory);
      setMoveModalPrompt(null);
    } catch {
      // promptStore already reported the failure; keep the modal open so the user can retry.
    }
  };

  const handleConfirmRename = async () => {
    if (!renameOldCategory.trim() || !renameNewCategory.trim()) return;
    try {
      await renameCategory(renameOldCategory, renameNewCategory);
      setRenameOldCategory('');
      setRenameNewCategory('');
      setIsManageModalOpen(false);
    } catch {
      // Partial rename: reload so the list shows exactly what was saved.
      await fetchPrompts();
      setIsManageModalOpen(false);
    }
  };

  return (
    <div className="flex flex-col h-full space-y-3">
      {/* Search & Actions Bar */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <svg
            className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search prompts"
            placeholder="Search prompts (/)"
            className="w-full pl-9 pr-8 py-2 bg-canvas text-sm text-primary rounded-xl border border-border-subtle focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none transition-all placeholder:text-muted"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-primary"
            >
              ×
            </button>
          )}
        </div>

        {/* Manage Categories Button */}
        <Tooltip content="Add, rename or remove categories" isName>
          <button
            onClick={() => setIsManageModalOpen(true)}
            className="p-2 bg-surface hover:bg-surface-elevated text-secondary hover:text-primary text-xs font-medium rounded-xl border border-border-subtle transition-all shrink-0"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
            </svg>
          </button>
        </Tooltip>

        {onCreateNew && (
          <button
            onClick={onCreateNew}
            className="px-3.5 py-2 bg-primary-600 hover:bg-primary-500 active:bg-primary-700 text-white text-xs font-semibold rounded-xl shadow-sm transition-all flex items-center gap-1.5 shrink-0"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" />
            </svg>
            <span>New</span>
          </button>
        )}
      </div>

      {/* Root Category Pills */}
      <div className="flex flex-wrap items-center gap-1.5 pb-1">
        {rootCategories.map(cat => (
          <button
            key={cat}
            onClick={() => handleSelectRootCategory(cat)}
            className={`px-3 py-1 rounded-lg text-xs font-medium transition-all shrink-0 flex items-center gap-1.5 ${
              selectedRootCategory === cat
                ? 'bg-primary-600 text-white shadow-sm'
                : 'bg-surface hover:bg-surface-elevated text-secondary hover:text-primary border border-border-subtle'
            }`}
          >
            <span>{cat === 'Favorites' ? <><Icon as={Star} /> Favorites</> : cat}</span>
            {subCategoriesMap[cat] && subCategoriesMap[cat].length > 0 && (
              <span className={`text-[10px] px-1 rounded ${selectedRootCategory === cat ? 'bg-primary-700 text-primary-100' : 'bg-canvas text-muted'}`}>
                {subCategoriesMap[cat].length}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Subcategory Pills Row (revealed when selected root category has children) */}
      {activeSubCategories.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto py-1 px-1 bg-surface-elevated/30 rounded-lg border border-border-subtle/50 text-xs">
          <span className="text-[11px] text-muted font-medium shrink-0 px-1">Subcategory:</span>
          <button
            onClick={() => setSelectedSubCategory(null)}
            className={`px-2 py-0.5 rounded text-[11px] font-medium transition-all shrink-0 ${
              selectedSubCategory === null
                ? 'bg-primary-500/20 text-primary-300 font-semibold border border-primary-500/30'
                : 'text-secondary hover:text-primary hover:bg-surface'
            }`}
          >
            All {selectedRootCategory}
          </button>
          {activeSubCategories.map(sub => (
            <button
              key={sub}
              onClick={() => setSelectedSubCategory(sub)}
              className={`px-2 py-0.5 rounded text-[11px] font-medium transition-all shrink-0 ${
                selectedSubCategory === sub
                  ? 'bg-primary-500/20 text-primary-300 font-semibold border border-primary-500/30'
                  : 'text-secondary hover:text-primary hover:bg-surface'
              }`}
            >
              {sub}
            </button>
          ))}
        </div>
      )}

      {/* Tags Row */}
      {allTags.length > 0 && (
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5 scrollbar-none text-[11px]">
          <span className="text-muted shrink-0 text-[10px] uppercase font-semibold">Tags:</span>
          {selectedTag && (
            <button
              onClick={() => setSelectedTag(null)}
              className="px-2 py-0.5 rounded-full bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 shrink-0 font-medium"
            >
              Clear #{selectedTag} ×
            </button>
          )}
          {allTags.map(tag => (
            <button
              key={tag}
              onClick={() => setSelectedTag(prev => prev === tag ? null : tag)}
              className={`px-2 py-0.5 rounded-full border transition-all shrink-0 ${
                selectedTag === tag
                  ? 'bg-primary-500/20 text-primary-300 border-primary-500/40 font-semibold'
                  : 'bg-canvas text-secondary hover:text-primary border-border-subtle hover:border-border-prominent'
              }`}
            >
              #{tag}
            </button>
          ))}
        </div>
      )}

      {/* Prompts Cards List */}
      <div className="lg:flex-1 lg:overflow-y-auto space-y-2.5 lg:pr-1">
        {isLoading ? (
          <div className="space-y-3 animate-pulse">
            {[1, 2, 3].map(i => (
              <div key={i} className="h-24 bg-surface-elevated rounded-xl border border-border-subtle" />
            ))}
          </div>
        ) : filteredPrompts.length === 0 ? (
          <div className="text-center py-12 px-4 rounded-xl border border-dashed border-border-subtle bg-surface/30">
            <div className="w-10 h-10 mx-auto rounded-full bg-primary-500/10 text-primary-400 flex items-center justify-center mb-3">
              <Icon as={Clipboard} />
            </div>
            <p className="text-sm font-medium text-primary">No prompts found</p>
            <p className="text-xs text-muted mt-1 max-w-xs mx-auto">
              {searchQuery || selectedTag ? 'Try changing your search keywords, category, or tag filter.' : 'Create your first prompt template to accelerate your workflow.'}
            </p>
            {onCreateNew && (
              <button
                onClick={onCreateNew}
                className="mt-4 px-3 py-1.5 bg-primary-600 hover:bg-primary-500 text-white text-xs font-medium rounded-lg shadow-sm"
              >
                Create Prompt
              </button>
            )}
          </div>
        ) : (
          filteredPrompts.map(prompt => {
            const isSelected = selectedPromptId === prompt.id;
            const hasAutoSubmit = prompt.text.includes('[AUTOSUBMIT]');
            const hasMimic = /\[MIMIC/i.test(prompt.text);
            const varCount = resolveTemplatePreview(prompt.text).variables.length;
            const categoryDisplay = prompt.category ? prompt.category.split(/[/\\]/).join(' › ') : 'General';

            return (
              <div
                key={prompt.id}
                onClick={() => onPromptSelect(prompt.id)}
                className={`p-4 rounded-xl border cursor-pointer transition-all ${
                  isSelected
                    ? 'bg-primary-500/10 border-primary-500 ring-1 ring-primary-500 shadow-glow-primary/20'
                    : 'bg-surface hover:bg-surface-elevated/70 border-border-subtle hover:border-border-prominent'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-primary line-clamp-2 leading-relaxed">
                      {prompt.text}
                    </p>

                    {/* Meta row & Token Badges */}
                    <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                      {/* Hierarchical Category Pill */}
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-canvas border border-border-subtle text-secondary flex items-center gap-1">
                        <svg className="w-3 h-3 text-muted" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
                        </svg>
                        <span>{categoryDisplay}</span>
                      </span>

                      {/* Prompt Tags */}
                      {prompt.tags && prompt.tags.map(t => (
                        <span key={t} className="text-[10px] px-1.5 py-0.2 rounded bg-primary-500/10 text-primary-300 border border-primary-500/20 font-mono">
                          #{t.replace(/^#/, '')}
                        </span>
                      ))}

                      {varCount > 0 && (
                        <span className="token-badge token-badge-var">
                          {varCount} {varCount === 1 ? 'var' : 'vars'}
                        </span>
                      )}

                      {hasAutoSubmit && (
                        <Tooltip content="Presses Enter after pasting">
                          <span className="token-badge token-badge-macro">
                            <Icon as={Zap} /> Auto-Submit
                          </span>
                        </Tooltip>
                      )}

                      {hasMimic && (
                        <Tooltip content="Types the text like a person instead of pasting">
                          <span className="token-badge token-badge-macro">
                            <Icon as={Timer} /> Mimic
                          </span>
                        </Tooltip>
                      )}

                      {prompt.updated_at && (
                        <span className="text-[10px] text-muted ml-auto font-mono">
                          {new Date(prompt.updated_at).toLocaleDateString()}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Actions column */}
                  <div className="flex items-center gap-1 shrink-0 -mr-1">
                    {/* Quick Move Category Button */}
                    <Tooltip content="Move this prompt to another category" isName>
                      <button
                        type="button"
                        onClick={(e) => handleOpenMoveModal(e, prompt)}
                        className="p-1.5 rounded-lg text-muted hover:text-primary transition-colors"
                      >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
                        </svg>
                      </button>
                    </Tooltip>

                    <Tooltip content={prompt.is_favorite ? (prompt.category === 'Pinned' ? 'Remove favorite and unpin' : 'Remove favorite') : 'Favorite'} isName>
                      <button
                        type="button"
                        onClick={(e) => handleToggleFav(e, prompt.id)}
                        className={`p-1.5 rounded-lg transition-colors ${
                          prompt.is_favorite ? 'text-amber-400 hover:text-amber-300' : 'text-muted hover:text-secondary'
                        }`}
                      >
                        <svg className="w-4 h-4" fill={prompt.is_favorite ? 'currentColor' : 'none'} viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
                        </svg>
                      </button>
                    </Tooltip>

                    <Tooltip content="Copy the template with tokens left in">
                      <button
                        type="button"
                        onClick={(e) => handleCopyRaw(e, prompt.text)}
                        className="p-1.5 rounded-lg text-muted hover:text-primary transition-colors font-mono text-[11px] leading-4"
                        aria-label="Copy raw template"
                      >
                        {'{ }'}
                      </button>
                    </Tooltip>

                    <Tooltip content="Copy with every token filled in">
                      <button
                        type="button"
                        onClick={(e) => handleCopy(e, prompt.id)}
                        className="p-1.5 rounded-lg text-muted hover:text-primary transition-colors"
                        aria-label="Copy, filled in"
                      >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                        </svg>
                      </button>
                    </Tooltip>

                    <Tooltip content="Delete this prompt" isName>
                      <button
                        type="button"
                        onClick={(e) => handleDelete(e, prompt.id)}
                        className="p-1.5 rounded-lg text-muted hover:text-rose-400 transition-colors"
                      >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                      </button>
                    </Tooltip>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      <DeletedPrompts />

      {/* Quick Move Category Modal */}
      {moveModalPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-md bg-surface border border-border-subtle rounded-2xl shadow-elevated p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-primary flex items-center gap-2">
                <span><Icon as={Folder} /></span>
                <span>Move to category</span>
              </h3>
              <button
                onClick={() => setMoveModalPrompt(null)}
                className="text-muted hover:text-primary text-sm p-1"
              >
                <Icon as={X} />
              </button>
            </div>

            <p className="text-xs text-secondary">
              Organize this snippet into a category or subcategory (e.g. <code className="text-primary-300">Coding/Rust</code> or <code className="text-primary-300">Writing/Email</code>).
            </p>

            <div>
              <label className="block text-xs font-medium text-secondary mb-1">
                Category Path
              </label>
              <input
                type="text"
                value={newCategoryInput}
                onChange={(e) => setNewCategoryInput(e.target.value)}
                placeholder="e.g. Coding/Rust"
                className="w-full px-3 py-2 bg-canvas text-sm text-primary rounded-xl border border-border-subtle focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none"
                autoFocus
              />
            </div>

            {/* Quick Pick Existing Categories */}
            {allCategories.length > 0 && (
              <div>
                <label className="block text-[11px] uppercase font-semibold text-muted mb-1.5">
                  Or pick an existing category:
                </label>
                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-1">
                  {allCategories.map(cat => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setNewCategoryInput(cat)}
                      className={`px-2.5 py-1 text-xs rounded-lg border transition-all ${
                        newCategoryInput === cat
                          ? 'bg-primary-600 text-white border-primary-500 font-medium'
                          : 'bg-canvas text-secondary hover:text-primary border-border-subtle'
                      }`}
                    >
                      {cat.replace('/', ' › ')}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border-subtle">
              <button
                type="button"
                onClick={() => setMoveModalPrompt(null)}
                className="px-3 py-1.5 text-xs text-secondary hover:text-primary"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmMove}
                className="px-4 py-1.5 bg-primary-600 hover:bg-primary-500 text-white text-xs font-semibold rounded-lg shadow-sm"
              >
                Save Category
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Category Manager Modal */}
      {isManageModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-lg bg-surface border border-border-subtle rounded-2xl shadow-elevated p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-primary flex items-center gap-2">
                <span><Icon as={Folder} /></span>
                <span>Category & Hierarchy Manager</span>
              </h3>
              <button
                onClick={() => setIsManageModalOpen(false)}
                className="text-muted hover:text-primary text-sm p-1"
              >
                <Icon as={X} />
              </button>
            </div>

            <p className="text-xs text-secondary leading-relaxed">
              Renaming a category updates every prompt in it.
            </p>

            {/* Existing Categories List */}
            <div className="space-y-1.5 max-h-48 overflow-y-auto p-2 bg-canvas rounded-xl border border-border-subtle">
              {allCategories.length === 0 ? (
                <p className="text-xs text-muted text-center py-4">No categories created yet.</p>
              ) : (
                allCategories.map(cat => {
                  const count = prompts.filter(p => p.category === cat).length;
                  return (
                    <div key={cat} className="flex items-center justify-between py-1.5 px-2.5 rounded-lg hover:bg-surface text-xs">
                      <span className="font-medium text-primary flex items-center gap-1.5">
                        <span className="text-muted"><Icon as={Folder} /></span>
                        <span>{cat.replace('/', ' › ')}</span>
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-muted font-mono">{count} clips</span>
                        <button
                          type="button"
                          onClick={() => {
                            setRenameOldCategory(cat);
                            setRenameNewCategory(cat);
                          }}
                          className="px-2 py-0.5 rounded bg-surface hover:bg-surface-elevated text-secondary hover:text-primary text-[11px] border border-border-subtle"
                        >
                          Rename
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Rename Category Form */}
            {renameOldCategory && (
              <div className="p-3 bg-primary-500/5 border border-primary-500/20 rounded-xl space-y-2">
                <div className="text-xs font-semibold text-primary-300">
                  Rename category: <span className="font-mono">{renameOldCategory}</span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={renameNewCategory}
                    onChange={(e) => setRenameNewCategory(e.target.value)}
                    placeholder="New category name or path..."
                    className="flex-1 px-3 py-1.5 bg-canvas text-xs text-primary rounded-lg border border-border-subtle focus:border-primary-500 outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleConfirmRename}
                    className="px-3 py-1.5 bg-primary-600 hover:bg-primary-500 text-white text-xs font-semibold rounded-lg shrink-0"
                  >
                    Apply Rename
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRenameOldCategory('');
                      setRenameNewCategory('');
                    }}
                    className="px-2 py-1.5 text-xs text-secondary hover:text-primary"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div className="flex justify-end pt-2 border-t border-border-subtle">
              <button
                type="button"
                onClick={() => setIsManageModalOpen(false)}
                className="px-4 py-2 bg-surface hover:bg-surface-elevated text-secondary hover:text-primary text-xs font-medium rounded-lg border border-border-subtle"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};