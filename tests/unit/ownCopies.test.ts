import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const SRC = join(__dirname, '..', '..', 'src')

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.(ts|tsx)$/.test(name) && !/\.test\./.test(name) ? [path] : []
  })
}

describe("PromptPro's own copies", () => {
  it('go through copyText (the backend marks them) instead of navigator.clipboard', () => {
    const direct = sources(SRC).filter(f => readFileSync(f, 'utf8').includes('navigator.clipboard.writeText'))
    expect(direct.map(f => f.slice(SRC.length + 1))).toEqual([])
  })
})
