import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

// The Linux release files come from ci/linux/release.sh: built from a committed revision, and each
// one started on a clean system before its sum is printed.
const script = readFileSync('ci/linux/release.sh', 'utf8')
const image = readFileSync('ci/linux/Dockerfile', 'utf8')

describe('Linux release build (ci/linux/release.sh)', () => {
  it('builds the committed revision for x86_64, as a .deb and an AppImage', () => {
    expect(script).toMatch(/git -C "\$repo" archive "\$ref" \| tar -xm/)
    expect(script).toMatch(/--platform linux\/amd64/)
    expect(script).toMatch(/tauri build --bundles deb,appimage/)
    expect(script).toContain('the app was not rebuilt from this revision')
  })

  it('has the tool the AppImage step downloads with in the build image', () => {
    expect(image).toMatch(/\bwget\b/)
  })

  it('starts both files on a clean Ubuntu before it prints sums and passes', () => {
    const deb = script.indexOf('=== the .deb starts')
    const appimage = script.indexOf('=== the AppImage contents start')
    const sums = script.indexOf('shasum -a 256')
    expect(deb).toBeGreaterThan(script.indexOf('tauri build'))
    expect(appimage).toBeGreaterThan(deb)
    expect(sums).toBeGreaterThan(appimage)
    expect(script.indexOf('=== ALL PASSED')).toBeGreaterThan(sums)
    expect(script).toMatch(/unsquashfs .* "\$image"/)
  })

  it('carries one version in every file that names it', () => {
    const v = JSON.parse(readFileSync('package.json', 'utf8')).version
    expect(JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).package.version).toBe(v)
    expect(JSON.parse(readFileSync('chrome-extension/manifest.json', 'utf8')).version).toBe(v)
    expect(readFileSync('src-tauri/Cargo.toml', 'utf8')).toContain(`\nversion = "${v}"`)
  })
})
