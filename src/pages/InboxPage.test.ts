import { describe, it, expect } from 'vitest'
import { filterInbox, parseAppList, type InboxItem } from './InboxPage'

const item = (id: string, text: string, sourceApp: string | null = null): InboxItem =>
  ({ id, text, sourceApp, createdAt: '', lastSeen: '', deletedAt: null, image: null })

describe('Inbox filter', () => {
  const items = [item('1', 'Refactor this function', 'Xcode'), item('2', 'Meeting notes', 'Notes'), item('3', 'misc')]

  it('matches text or source app, case-insensitively', () => {
    expect(filterInbox(items, 'REFACTOR').map(i => i.id)).toEqual(['1'])
    expect(filterInbox(items, 'notes').map(i => i.id)).toEqual(['2'])
  })

  it('returns everything for a blank query and copes with unknown apps', () => {
    expect(filterInbox(items, '  ')).toHaveLength(3)
    expect(filterInbox(items, 'xcode').map(i => i.id)).toEqual(['1'])
  })
})

describe('ignored apps box', () => {
  it('splits on lines or commas, trims, drops blanks and case-insensitive repeats', () => {
    expect(parseAppList('1Password\n bitwarden ,\n\nBitwarden, Notes')).toEqual(['1Password', 'bitwarden', 'Notes'])
  })
})
