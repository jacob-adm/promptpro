import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

// These pages once used fixed light-theme colours (white cards, gray text)
// that were unreadable in dark mode. They must use the theme tokens.
const FILES = [
  'src/pages/LibraryPage.tsx',
  'src/pages/ExperimentsPage.tsx',
  'src/components/LibraryManager.tsx',
  'src/components/ExperimentManager.tsx',
  'src/components/ExperimentVariants.tsx',
]
// text-white stays allowed: it sits on the solid primary buttons in both themes.
const FIXED = /\b(?:bg-white|(?:bg|text|border|divide)-(?:gray|indigo)-\d+)\b/g

describe('theme tokens', () => {
  it.each(FILES)('%s uses theme colours only', file => {
    expect(readFileSync(file, 'utf8').match(FIXED) ?? []).toEqual([])
  })
})
