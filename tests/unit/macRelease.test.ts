import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// The macOS release files come from ci/macos/release.sh: signed with a Developer ID, notarized by Apple and
// accepted by Gatekeeper before their sums are printed. Without a Developer ID or a notary key it refuses to
// start, before it builds anything or creates the output folder.
const script = readFileSync('ci/macos/release.sh', 'utf8')
const developerId = 'Developer ID Application: Example Person (ABCDE12345)'

function release(env: Record<string, string>) {
  const home = mkdtempSync(join(tmpdir(), 'promptpro-release-'))
  const out = join(home, 'out')
  const run = spawnSync('bash', ['ci/macos/release.sh', out], {
    env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: home, ...env },
    encoding: 'utf8',
  })
  return { status: run.status, stderr: run.stderr, home, made: existsSync(out) }
}

describe('macOS release build (ci/macos/release.sh)', () => {
  it.each([
    ['no signing identity', {}],
    ['the ad hoc identity', { APPLE_SIGNING_IDENTITY: '-' }],
    ['a development certificate', { APPLE_SIGNING_IDENTITY: 'Apple Development: Example Person (ABCDE12345)' }],
  ])('refuses %s', (_, env) => {
    const run = release(env)
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('set APPLE_SIGNING_IDENTITY to a "Developer ID Application')
    expect(run.made).toBe(false)
  })

  it('refuses to build without a notary key', () => {
    const run = release({ APPLE_SIGNING_IDENTITY: developerId, APPLE_API_ISSUER: 'issuer' })
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('set APPLE_API_KEY and APPLE_API_ISSUER')
    expect(run.made).toBe(false)
  })

  it('refuses a notary key whose file is missing', () => {
    const run = release({ APPLE_SIGNING_IDENTITY: developerId, APPLE_API_KEY: 'KEY123', APPLE_API_ISSUER: 'issuer' })
    expect(run.status).toBe(1)
    expect(run.stderr).toMatch(/no App Store Connect API key file at .*\/\.appstoreconnect\/private_keys\/AuthKey_KEY123\.p8/)
    expect(run.made).toBe(false)
  })

  it('passes those checks when the identity and the key file are there', () => {
    const home = mkdtempSync(join(tmpdir(), 'promptpro-release-'))
    mkdirSync(join(home, 'keys'))
    writeFileSync(join(home, 'keys', 'key.p8'), 'not a real key')
    const run = release({
      APPLE_SIGNING_IDENTITY: developerId, APPLE_API_KEY: 'KEY123', APPLE_API_ISSUER: 'issuer',
      APPLE_API_KEY_PATH: join(home, 'keys', 'key.p8'),
    })
    // The next check is the platform (Linux) or the keychain, which holds no such certificate (macOS).
    expect(run.status).toBe(1)
    expect(run.stderr).toMatch(/runs on macOS only|no certificate "Developer ID Application: Example Person \(ABCDE12345\)" in the keychain/)
    expect(run.made).toBe(false)
  })

  it('checks every file the way macOS checks a download before it prints sums', () => {
    const sums = script.indexOf('shasum -a 256')
    for (const check of [
      'xcrun stapler validate "$app"',
      'accepted "$app" --type execute',
      'notarize "$dmg"',
      'xcrun stapler validate "$dmg"',
      'accepted "$dmg" --type open',
      'notarize "$work/host.zip"',
      'accepted "$work/unzipped/PromptPro.app" --type execute',
    ]) {
      expect(script.indexOf(check), check).toBeGreaterThan(script.indexOf('npm run build:macos'))
      expect(script.indexOf(check), check).toBeLessThan(sums)
    }
    expect(script.indexOf('=== ALL PASSED')).toBeGreaterThan(sums)
  })
})
