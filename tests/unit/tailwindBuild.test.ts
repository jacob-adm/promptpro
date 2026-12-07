import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import postcss from 'postcss'
import postcssLoadConfig from 'postcss-load-config'

// Guards against the app shipping unstyled: the project's PostCSS config must
// run Tailwind, so the built CSS has real utility rules and no raw directives.
describe('Tailwind build', () => {
  it('compiles index.css into utility classes', async () => {
    const { plugins } = await postcssLoadConfig({}, process.cwd())
    const css = readFileSync('src/index.css', 'utf8')
    const out = await postcss(plugins).process(css, { from: 'src/index.css' })
    expect(out.css).not.toContain('@tailwind')
    expect(out.css).toMatch(/\.flex\s*\{\s*display:\s*flex/)
  }, 30000)
})
