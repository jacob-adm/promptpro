import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

// Each release's notes must say how its files were built. GitHub Actions does not run for this
// repository, so a CI build may be claimed only next to the run that did it; a release built by
// hand names the commit, the machine, the commands and the SHA-256 of every file.
const notes = readFileSync('RELEASE_NOTES.md', 'utf8')
const releases = notes.split('\n## ').slice(1).map(r => ({ version: r.split(/[\s\n]/)[0], text: r }))
const built = (text: string) => (text.split('\n### How the files are built\n')[1] ?? '').split('\n### ')[0]
const release = (v: string) => releases.find(r => r.version === v)?.text ?? ''

describe('release provenance (RELEASE_NOTES.md)', () => {
  it('has a section on how the files are built for every release', () => {
    expect(releases.map(r => r.version)).toEqual(['v1.1.22', 'v1.1.21', 'v1.1.20', 'v1.1.19', 'v1.1.18', 'v1.1.17', 'v1.1.16', 'v1.1.15', 'v1.1.14', 'v1.1.13', 'v1.1.12', 'v1.1.11', 'v1.1.10', 'v1.1.9', 'v1.1.8', 'v1.1.7', 'v1.1.6', 'v1.1.5', 'v1.1.4', 'v1.1.3', 'v1.1.2', 'v1.1.1', 'v1.1.0', 'v1.0.0'])
    for (const r of releases) expect(built(r.text), `${r.version} has no "How the files are built"`).not.toBe('')
  })

  it('v1.0.0 links the CI run, names the commit, says how to check the files, and that no later CI build exists', () => {
    const section = built(release('v1.0.0'))
    expect(section).toMatch(/https:\/\/github\.com\/jacob-adm\/promptpro\/actions\/runs\/\d+/)
    expect(section).toMatch(/commit `[0-9a-f]{7,40}`/)
    expect(section).toMatch(/shasum -a 256 -c SHA256SUMS\.txt/)
    expect(section).toMatch(/no CI build exists for any commit after that date/)
  })

  it('v1.1.0 was built by hand and says from what, how, and with which sums', () => {
    const section = built(release('v1.1.0'))
    expect(section).toMatch(/built by hand/)
    expect(section).toMatch(/commit `[0-9a-f]{7,40}`/)
    expect(section).toMatch(/npm run build:macos/)
    expect(section).toMatch(/shasum -a 256 -c SHA256SUMS\.txt/)
    expect(section.match(/`[0-9a-f]{64}`/g)?.length, 'a SHA-256 for every file').toBe(4)
    expect(section).not.toMatch(/actions\/runs/)
  })

  it.each(['v1.1.1', 'v1.1.2', 'v1.1.3', 'v1.1.4', 'v1.1.5', 'v1.1.6', 'v1.1.7', 'v1.1.8', 'v1.1.9', 'v1.1.10', 'v1.1.11', 'v1.1.12', 'v1.1.13', 'v1.1.14', 'v1.1.15', 'v1.1.16', 'v1.1.17', 'v1.1.18', 'v1.1.19', 'v1.1.20', 'v1.1.21', 'v1.1.22'])('%s was built by hand and says from what, how, and with which sums, for macOS and Linux', version => {
    const section = built(release(version))
    expect(section).toMatch(/built by hand/)
    expect(section).toMatch(/commit `[0-9a-f]{7,40}`/)
    expect(section).toMatch(/npm run build:macos/)
    expect(section).toMatch(/ci\/linux\/release\.sh/)
    expect(section).toMatch(/shasum -a 256 -c SHA256SUMS\.txt/)
    expect(section.match(/`[0-9a-f]{64}`/g)?.length, 'a SHA-256 for every file').toBe(6)
    expect(section).toMatch(/\.deb` \| `[0-9a-f]{64}`/)
    expect(section).toMatch(/\.AppImage` \| `[0-9a-f]{64}`/)
    expect(section).not.toMatch(/actions\/runs/)
  })

  it.each(['v1.1.10', 'v1.1.11', 'v1.1.12', 'v1.1.13', 'v1.1.14', 'v1.1.15', 'v1.1.16', 'v1.1.17', 'v1.1.18', 'v1.1.19', 'v1.1.20', 'v1.1.21', 'v1.1.22'])('%s says its macOS files were signed with a Developer ID and notarized, and by what', version => {
    const section = built(release(version))
    expect(section).toMatch(/`ci\/macos\/release\.sh`/)
    expect(section).toMatch(/Developer ID Application certificate of team `74P86QE43S`/)
    expect(section).toMatch(/has Apple notarize the app/)
    expect(section).not.toMatch(/ad-hoc signature/)
  })

  it('claims a CI build nowhere else', () => {
    const outside = releases.map(r => r.text.replace(built(r.text), '')).join('\n')
    expect(outside).not.toMatch(/GitHub Actions|\bCI\b/)
  })
})
