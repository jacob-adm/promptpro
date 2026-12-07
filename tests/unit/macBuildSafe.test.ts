import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

// Building the macOS disk image runs a Finder script that lays out its window. Positioning the
// image's Applications link makes Finder copy the new PromptPro.app over the one installed in
// /Applications. With CI set, Tauri's disk image script skips that Finder step.
const scripts: Record<string, string> = JSON.parse(readFileSync('package.json', 'utf8')).scripts

describe('macOS build scripts leave the installed app alone', () => {
  it.each(['build:macos', 'package:macos'])('%s sets CI so the Finder layout step is skipped', name => {
    expect(scripts[name]).toMatch(/^CI=true tauri build\b/)
  })

  it('the build instructions use them', () => {
    expect(readFileSync('docs/DEVELOPER_GUIDE.md', 'utf8')).toContain('npm run build:macos')
    expect(readFileSync('docs/RELEASE_CHECKLIST.md', 'utf8')).toContain('npm run build:macos')
  })
})
