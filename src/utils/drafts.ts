// Unsaved editor drafts, kept across quit and relaunch so typed text is never lost.
// One draft per prompt ("new" for a prompt not yet created); cleared when the prompt is saved.

export interface Draft {
  text: string;
  category: string;
  contextId: string;
}

/** A stored draft also keeps what was saved when it was written, to tell which fields the user edited. */
export interface StoredDraft extends Draft {
  saved?: Draft;
}

const PREFIX = 'promptpro-draft:';

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function draftKey(promptId?: string): string {
  return PREFIX + (promptId || 'new');
}

function parse(d: Partial<Record<keyof Draft, unknown>> | null | undefined): Draft | null {
  return d && typeof d.text === 'string'
    ? { text: d.text, category: String(d.category ?? ''), contextId: String(d.contextId ?? '') }
    : null;
}

export function loadDraft(promptId?: string): StoredDraft | null {
  try {
    const raw = storage()?.getItem(draftKey(promptId));
    if (!raw) return null;
    const d = JSON.parse(raw);
    const draft = parse(d);
    const saved = parse(d?.saved);
    return draft && saved ? { ...draft, saved } : draft;
  } catch {
    return null;
  }
}

export function saveDraft(promptId: string | undefined, draft: StoredDraft): void {
  try {
    storage()?.setItem(draftKey(promptId), JSON.stringify(draft));
  } catch {
    // Storage full or unavailable: the editor still works, only the safety net is missing.
  }
}

export function clearDraft(promptId?: string): void {
  try {
    storage()?.removeItem(draftKey(promptId));
  } catch {
    // ignore
  }
}

/** The draft on top of what is saved now: only the fields the user edited, so a field that was changed
 *  outside in the meantime keeps its new value. A draft from before `saved` was kept comes back whole. */
export function draftOver({ saved: was, ...draft }: StoredDraft, now: Draft): Draft {
  if (!was) return draft;
  const pick = (field: keyof Draft) => (draft[field] !== was[field] ? draft[field] : now[field]);
  return { text: pick('text'), category: pick('category'), contextId: pick('contextId') };
}

/** True when the draft differs from what is saved, so restoring it would bring back unsaved work. */
export function differs(draft: Draft, saved: Draft): boolean {
  return draft.text !== saved.text || draft.category !== saved.category || draft.contextId !== saved.contextId;
}
