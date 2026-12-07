import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

// The coloured text classes are pale shades chosen for the dark theme. src/index.css redraws each
// in a dark shade of the same hue in the light theme. This test fails if a coloured text class is
// used without a light-theme colour, or if a light-theme colour falls below WCAG AA (4.5:1).

const css = readFileSync('src/index.css', 'utf8')

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(p) && !/\.test\./.test(p) ? [p] : []
  })
}

const HUES = 'red|rose|pink|fuchsia|purple|violet|indigo|primary|blue|sky|cyan|teal|emerald|green|lime|yellow|amber|orange'
// Shades dark enough on their own in both themes are left alone.
const DARK_ENOUGH = 700

const hex = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
const lum = (c: number[]) => {
  const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
const mix = (c: number[], base: number[], alpha: number) => c.map((v, i) => v * alpha + base[i] * (1 - alpha))

// Light-theme surfaces, from :root in src/index.css.
const light = css.split(':root.dark')[0]
const surface = (name: string) => hex(light.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i'))![1])
const SURFACES = [surface('bg-canvas'), surface('bg-surface'), surface('bg-surface-elevated')]
// The 500 shade of each hue (Tailwind's defaults), for the tinted badge backgrounds (up to 25%).
const HUE_500: Record<string, string> = {
  primary: '#6366f1', indigo: '#6366f1', rose: '#f43f5e', red: '#ef4444', emerald: '#10b981',
  amber: '#f59e0b', sky: '#0ea5e9', purple: '#a855f7',
}

// Light-theme rules: `:root:not(.dark) <selectors> { color: #xxxxxx; }`
const rules = [...css.matchAll(/:root:not\(\.dark\)\s+([^{]+)\{\s*color:\s*(#[0-9a-f]{6});\s*\}/gi)]
  .map(m => ({ classes: [...m[1].matchAll(/\.([a-z0-9-]+)/g)].map(c => c[1]), color: m[2] }))
const lightColour = new Map(rules.flatMap(r => r.classes.map(c => [c, r.color] as [string, string])))

describe('light theme text contrast', () => {
  it('gives every pale coloured text class used in src/ a light-theme colour', () => {
    const used = new Set(walk('src').flatMap(f =>
      [...readFileSync(f, 'utf8').matchAll(new RegExp(`(?<![:\\w-])text-(${HUES})-(\\d{2,3})(?![\\w/-])`, 'g'))]
        .filter(m => Number(m[2]) < DARK_ENOUGH).map(m => m[0])))
    expect(used.size).toBeGreaterThan(5)
    expect([...used].filter(c => !lightColour.has(c)).sort()).toEqual([])
  })

  it('keeps each light-theme colour at 4.5:1 on the light surfaces and on 25% tints of its hue', () => {
    expect(rules.length).toBeGreaterThan(5)
    for (const [cls, color] of lightColour) {
      const h = cls.match(new RegExp(`(${HUES})`))?.[1] ?? { var: 'indigo', macro: 'amber', security: 'emerald', filter: 'purple' }[cls.replace('token-badge-', '')]
      const backgrounds = SURFACES.concat(SURFACES.map(s => mix(hex(HUE_500[h!]), s, 0.25)))
      for (const bg of backgrounds) expect(contrast(hex(color), bg), `${cls} ${color}`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('defines theme colours so Tailwind opacity modifiers (bg-surface/50) produce a rule', () => {
    // A plain var() colour makes Tailwind skip every /NN class silently; that left the palette panel transparent.
    const config = readFileSync('tailwind.config.js', 'utf8')
    expect(config).toMatch(/color-mix\(in srgb, var\(\$\{name\}\) calc\(<alpha-value> \* 100%\), transparent\)/)
    expect(config.match(/'var\(--[^']+'/g) ?? []).toEqual([])
  })

  it('defines text-primary, text-secondary and text-muted, each at 4.5:1 in both themes', () => {
    // Without these entries the three classes (hundreds of uses) produced no CSS and drew in the body colour.
    const config = readFileSync('tailwind.config.js', 'utf8')
    for (const t of ['primary', 'secondary', 'muted']) expect(config).toContain(`${t}: { DEFAULT: themed('--text-${t}') }`)
    const dark = css.split(':root.dark')[1].split('}')[0]
    const darkSurfaces = ['bg-canvas', 'bg-surface', 'bg-surface-elevated'].map(n => hex(dark.match(new RegExp(`--${n}:\\s*(#[0-9a-f]{6})`, 'i'))![1]))
    for (const [block, surfaces, theme] of [[light, SURFACES, 'light'], [dark, darkSurfaces, 'dark']] as const) {
      for (const t of ['primary', 'secondary', 'muted']) {
        const color = hex(block.match(new RegExp(`--text-${t}:\\s*(#[0-9a-f]{6})`, 'i'))![1])
        for (const bg of surfaces) expect(contrast(color, bg), `${theme} --text-${t}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })
})

