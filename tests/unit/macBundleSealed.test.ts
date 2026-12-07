import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

// macOS reports a downloaded app as "damaged" when only its binary is signed. The bundle is signed
// ad hoc as a whole, the macOS gate refuses a bundle that does not verify, and the install text
// names the way past the warning that macOS still offers.
describe('the macOS app bundle is sealed', () => {
  it('is signed ad hoc as a whole bundle by the build', () => {
    expect(JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).tauri.bundle.macOS.signingIdentity).toBe('-')
  })

  it('is verified by the macOS gate before any check runs', () => {
    const gate = readFileSync('ci/macos/run.sh', 'utf8')
    const verify = gate.indexOf('codesign --verify --deep --strict "$app"')
    expect(verify).toBeGreaterThan(gate.indexOf('tauri build'))
    expect(gate.indexOf('step checks')).toBeGreaterThan(verify)
  })

  it.each(['README.md', 'docs/manual/install.md'])('%s sends a first launch through Open Anyway', file => {
    const text = readFileSync(file, 'utf8')
    expect(text).toContain('**Open Anyway**')
    expect(text).not.toMatch(/right-click PromptPro and choose \*\*Open\*\*/)
  })
})
