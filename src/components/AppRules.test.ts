import { describe, it, expect } from 'vitest'
import { knownApps } from './AppRules'
import type { InboxItem } from '../pages/InboxPage'

const item = (sourceApp: string | null): InboxItem => ({
  id: Math.random().toString(), text: 't', sourceApp, createdAt: '', lastSeen: '', deletedAt: null, image: null,
})

describe('app rule suggestions', () => {
  it('lists each Inbox source app once, sorted, skipping unknown apps, PromptPro and apps that already have a rule', () => {
    const items = [item('Terminal'), item('Safari'), item(null), item('terminal'), item('PromptPro'), item(' Notes ')]
    expect(knownApps(items, [{ app: 'SAFARI', contextId: 'default', method: 'paste' }])).toEqual(['Notes', 'Terminal'])
  })
})
