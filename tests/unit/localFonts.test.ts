import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

// The app window must not fetch anything from the network to render: the fonts ship inside
// the app bundle, and no page or stylesheet points at a remote address.

const REMOTE = /(?:href|src)\s*=\s*["']https?:|url\(\s*["']?https?:|@import\s+(?:url\()?\s*["']?https?:/i
const FONTS = ['@fontsource-variable/inter', '@fontsource-variable/jetbrains-mono']

describe('fonts are bundled, nothing loads remotely', () => {
  it('index.html and the app stylesheet reference no remote address', () => {
    for (const f of ['index.html', 'src/index.css']) expect(readFileSync(f, 'utf8')).not.toMatch(REMOTE)
  })

  it('the entry point imports each bundled font, whose files are local and present', () => {
    const main = readFileSync('src/main.tsx', 'utf8')
    for (const pkg of FONTS) {
      expect(main).toContain(`import '${pkg}'`)
      const css = readFileSync(join('node_modules', pkg, 'index.css'), 'utf8')
      expect(css).not.toMatch(REMOTE)
      const files = [...css.matchAll(/url\(\s*["']?([^"')]+)/g)].map(m => m[1])
      expect(files.length).toBeGreaterThan(0)
      for (const f of files) expect(existsSync(join(dirname(join('node_modules', pkg, 'index.css')), f)), f).toBe(true)
    }
  })

  it('the font stacks name the bundled families first', () => {
    const tw = readFileSync('tailwind.config.js', 'utf8')
    expect(tw).toMatch(/sans:\s*\['Inter Variable'/)
    expect(tw).toMatch(/mono:\s*\['JetBrains Mono Variable'/)
    const css = readFileSync('src/index.css', 'utf8')
    expect(css).toMatch(/font-family:\s*'Inter Variable'/)
    expect(css).toMatch(/font-family:\s*'JetBrains Mono Variable'/)
  })
})
