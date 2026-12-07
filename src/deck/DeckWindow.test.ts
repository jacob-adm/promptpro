import { describe, it, expect } from 'vitest'
import { rankPrompts, methodFor } from './DeckWindow'
import type { Prompt } from '../types/prompt'

const p = (id: string, over: Partial<Prompt> = {}): Prompt => ({
  id, user_id: 'u', text: `text ${id}`, category: 'General', context_id: 'c',
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', last_used: null, ...over,
})

describe('Command Deck ranking', () => {
  it('puts the most recently used first, then favorites, then newest edits', () => {
    const ranked = rankPrompts([
      p('old-edit'),
      p('fav', { is_favorite: true }),
      p('new-edit', { updated_at: '2026-06-01T00:00:00Z' }),
      p('used', { last_used: '2026-11-01T00:00:00Z' }),
    ], '')
    expect(ranked.map(x => x.id)).toEqual(['used', 'fav', 'new-edit', 'old-edit'])
  })

  it('filters by text or category, ignoring case', () => {
    const ranked = rankPrompts([p('a', { text: 'Review this PR' }), p('b', { category: 'Coding/Rust' }), p('c')], 'rUsT')
    expect(ranked.map(x => x.id)).toEqual(['b'])
    expect(rankPrompts([p('a', { text: 'Review this PR' })], 'review').length).toBe(1)
  })

  it("lists the frontmost app's context first, keeping the usual order inside each group", () => {
    const ranked = rankPrompts([
      p('other-used', { last_used: '2026-11-01T00:00:00Z' }),
      p('code-old', { context_id: 'code' }),
      p('code-used', { context_id: 'code', last_used: '2026-10-01T00:00:00Z' }),
    ], '', 'code')
    expect(ranked.map(x => x.id)).toEqual(['code-used', 'code-old', 'other-used'])
    expect(rankPrompts([p('a', { context_id: 'code' })], 'nomatch', 'code')).toEqual([])
  })
})

describe('Command Deck key → inject method', () => {
  it('Enter pastes, Shift+Enter types, Alt+Enter copies only', () => {
    expect(methodFor({ shiftKey: false, altKey: false })).toBe('paste')
    expect(methodFor({ shiftKey: true, altKey: false })).toBe('type')
    expect(methodFor({ shiftKey: false, altKey: true })).toBe('clipboard')
  })

  it("plain Enter follows the app rule's method; Shift and Alt still override it", () => {
    expect(methodFor({ shiftKey: false, altKey: false }, 'type')).toBe('type')
    expect(methodFor({ shiftKey: false, altKey: false }, 'clipboard')).toBe('clipboard')
    expect(methodFor({ shiftKey: true, altKey: false }, 'clipboard')).toBe('type')
    expect(methodFor({ shiftKey: false, altKey: true }, 'type')).toBe('clipboard')
    expect(methodFor({ shiftKey: true, altKey: false }, 'type')).toBe('paste')
  })
})

describe('Command Deck unified list', () => {
  const clip = (id: string, text: string) => ({ id, text, sourceApp: 'Notes', createdAt: '', lastSeen: '', deletedAt: null, image: null })

  it('lists prompts first, then clips, and one query filters both', async () => {
    const { deckEntries } = await import('./DeckWindow')
    const prompts = [p('p1', { text: 'Review code' }), p('p2', { text: 'Write email' })]
    const clips = [clip('c1', 'code snippet'), clip('c2', 'grocery list')]
    expect(deckEntries(prompts, clips, '').map(e => `${e.kind}:${e.id}`)).toEqual(['prompt:p1', 'prompt:p2', 'clip:c1', 'clip:c2'])
    expect(deckEntries(prompts, clips, 'CODE').map(e => `${e.kind}:${e.id}`)).toEqual(['prompt:p1', 'clip:c1'])
  })
})
