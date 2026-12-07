// Unsaved editor drafts, kept across quit and relaunch so typed text is never lost.
// One draft per prompt ("new" for a prompt not yet created); cleared when the prompt is saved.

export interface Draft {
  text: string;
  category: string;
  contextId: string;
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

export function loadDraft(promptId?: string): Draft | null {
  try {
    const raw = storage()?.getItem(draftKey(promptId));
    if (!raw) return null;
    const d = JSON.parse(raw);
    return d && typeof d.text === 'string'
      ? { text: d.text, category: String(d.category ?? ''), contextId: String(d.contextId ?? '') }
      : null;
  } catch {
    return null;
  }
}

export function saveDraft(promptId: string | undefined, draft: Draft): void {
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

/** True when the draft differs from what is saved, so restoring it would bring back unsaved work. */
export function differs(draft: Draft, saved: Draft): boolean {
  return draft.text !== saved.text || draft.category !== saved.category || draft.contextId !== saved.contextId;
}
