import { describe, it, expect } from 'vitest'
import { describeHidden, describeImport, describePermission, formatBytes } from './SettingsPage'

describe('Settings helpers', () => {
  it('describes only what an import changed', () => {
    expect(describeImport({ added: 3, updated: 1, unchanged: 2, contextsAdded: 1, needsPermission: 0, hidden: [] })).toBe(
      '3 added, 1 updated, 2 already up to date, 1 context added')
    expect(describeImport({ added: 0, updated: 0, unchanged: 5, contextsAdded: 2, needsPermission: 0, hidden: [] })).toBe('5 already up to date, 2 contexts added')
    expect(describeImport({ added: 0, updated: 0, unchanged: 0, contextsAdded: 0, needsPermission: 0, hidden: [] })).toBe('Nothing to import')
    expect(describeImport({ added: 2, updated: 0, unchanged: 0, contextsAdded: 0, needsPermission: 1, hidden: [] })).toBe(
      '2 added, 1 prompt reads or writes files or sends by itself; PromptPro asks before its first use')
    expect(describePermission(3)).toBe('3 prompts read or write files or send by themselves; PromptPro asks before their first use')
  })

  it('names the arriving prompts that carry hidden characters', () => {
    expect(describeHidden([])).toBe('')
    expect(describeImport({ added: 1, updated: 0, unchanged: 0, contextsAdded: 0, needsPermission: 0, hidden: ['Summarise this'] })).toBe(
      '1 added, 1 prompt has hidden characters ("Summarise this"); PromptPro shows them before inserting')
    expect(describeHidden(['a', 'b', 'c', 'd', 'e'])).toBe(
      '5 prompts have hidden characters ("a", "b", "c" and 2 more); PromptPro shows them before inserting')
  })

  it('formats backup sizes', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(2048)).toBe('2.0 KB')
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB')
  })
})
