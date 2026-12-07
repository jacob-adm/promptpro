import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

// The extension's starter prompts are the first thing a new user reads: plain words only,
// no internal rule names and no real person's name.

const source = readFileSync('chrome-extension/background.js', 'utf8')
const starters = source.slice(source.indexOf('const DEFAULT_PROMPTS'), source.indexOf('];', source.indexOf('const DEFAULT_PROMPTS')))

describe('extension starter prompts', () => {
  it('name no person and no internal rule', () => {
    expect(starters).toContain("id: 'default-refactor'")
    expect(starters).not.toMatch(/karpathy|doctrine/i)
  })

  it('keep the refactor instructions in plain words', () => {
    const refactor = starters.slice(starters.indexOf("id: 'default-refactor'"))
    expect(refactor).toMatch(/^[^]*?text: 'Refactor the following function for simplicity: no unnecessary abstractions, clear and minimal changes, and strict type safety:\\n\\n\{\{selection\}\}'/)
  })
})
