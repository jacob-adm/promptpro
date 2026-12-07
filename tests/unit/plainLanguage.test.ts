import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

// PromptPro speaks in its own name and plain words: no ArsClip branding or
// unit names, no FIFO/LIFO labels on screen, and no developer jargon.
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : sources(path)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}

const BANNED: [string, RegExp][] = [
  ['ArsClip', /ArsClip/],
  ['ArsClip unit file names', /\bUnit\w+\.pas\b/],
  ['FIFO/LIFO as visible text', />\s*(FIFO|LIFO)\s*</],
  // Developer jargon the visual audit found on screen.
  ['jargon: "Cybernetic"', /Cybernetic/],
  ['jargon: "Prompt Studio Editor"', /Prompt Studio Editor/],
  ['jargon: "What Gets Injected"', /What Gets Injected/i],
  ['jargon: "Execution Behaviors"', /Execution Behaviors/i],
  ['jargon: "Active Sequence Queue"', /Active Sequence Queue/],
  ['jargon: "batch surgery"', /batch surgery/i],
  ['jargon: "Scratchpad assembly"', /Scratchpad assembly/i],
  ['jargon: "Holograms"', /Hologram/i],
]

describe('plain language', () => {
  it.each(BANNED)('no source contains %s', (_, re) => {
    expect(sources('src').filter(f => re.test(readFileSync(f, 'utf8')))).toEqual([])
  })
})
