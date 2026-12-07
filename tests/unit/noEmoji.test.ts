import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

// Icons come from one SVG set (lucide-react via components/Icon). Emoji render
// differently on every platform, ignore the theme colour and get read aloud.
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : sources(path)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}

const EMOJI = /[\p{Extended_Pictographic}\u2713\u2715]/u

describe('icons', () => {
  it('no UI source uses emoji as icons', () => {
    const hits = sources('src').flatMap(f =>
      readFileSync(f, 'utf8').split('\n').flatMap((line, i) => (EMOJI.test(line) ? [`${f}:${i + 1}`] : [])),
    )
    expect(hits).toEqual([])
  })
})
