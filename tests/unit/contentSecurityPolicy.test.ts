import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

// The window's content security policy: scripts, styles, fonts, pictures and connections come only
// from the app itself, so injected or remote content cannot run in it. A removed or widened policy fails here.

const security = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).tauri.security
const csp: string = security.csp ?? ''
const directives = Object.fromEntries(csp.split(';').map(d => d.trim()).filter(Boolean).map(d => {
  const [name, ...values] = d.split(/\s+/)
  return [name, values]
}))

const EXPECTED: Record<string, string[]> = {
  'default-src': ["'self'"],
  'script-src': ["'self'"],
  // The toast library adds a <style> element at runtime; styles cannot run code.
  'style-src': ["'self'", "'unsafe-inline'"],
  'font-src': ["'self'"],
  // Captured pictures arrive from the backend as data: URLs.
  'img-src': ["'self'", 'data:'],
  'connect-src': ["'self'"],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'form-action': ["'none'"],
  'frame-ancestors': ["'none'"],
}

describe('content security policy (src-tauri/tauri.conf.json)', () => {
  it('is set', () => {
    expect(csp).not.toBe('')
  })

  it('limits every directive to the app itself, exactly', () => {
    expect(directives).toEqual(EXPECTED)
  })

  it('never allows inline or evaluated script, or any remote source', () => {
    expect(directives['script-src']).not.toContain("'unsafe-inline'")
    expect(csp).not.toContain("'unsafe-eval'")
    expect(csp).not.toMatch(/https?:|\*|blob:/)
  })

  it('lets Tauri add hashes to script-src, and keeps only style-src as written', () => {
    expect(security.dangerousDisableAssetCspModification).toEqual(['style-src'])
    expect(security.devCsp).toBeUndefined()
  })
})
