import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

// macOS reports a downloaded app as "damaged" when only its binary is signed. Development and gate
// builds sign the bundle ad hoc as a whole, and the macOS gate refuses a bundle that does not verify.
// Release builds are signed with a Developer ID and notarized (ci/macos/release.sh), and the install
// text says so.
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

  it.each(['README.md', 'docs/manual/install.md'])('%s says the release is notarized, with no Open Anyway for it', file => {
    const text = readFileSync(file, 'utf8')
    expect(text).toContain('notarized by Apple')
    expect(text).not.toContain('is not signed by a registered developer')
    expect(text).not.toMatch(/right-click PromptPro and choose \*\*Open\*\*/)
  })
})
