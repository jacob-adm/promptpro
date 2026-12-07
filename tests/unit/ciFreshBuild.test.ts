import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

// The Linux, e2e and macOS gates must test the app built from the revision they were given. Cargo rebuilds by
// file time, so the scripts extract files with the current time and fail if the binary was not rebuilt.
// The binary is prompt-pro on Linux (Tauri renames it after the product) and promptpro in cargo's folder on the Mac.
describe.each(['ci/linux/run.sh', 'ci/e2e/run.sh', 'ci/macos/run.sh'])('%s', script => {
  const text = readFileSync(script, 'utf8')

  it('extracts the revision with the current file time', () => {
    expect(text).toMatch(/git -C "\$repo" archive "\$ref" \| tar -xm -C "\$work"/)
    expect(text).not.toMatch(/\| tar -x -C/)
  })

  it('fails when the app binary or the backend library is not newer than the start of the build', () => {
    expect(text).toMatch(/touch "?[^\s;"]*build-start"?; npx tauri build/)
    expect(text).toMatch(/\[\[ "?[^\s"]*(debug|release)\/prompt-?pro"? -nt "?[^\s"]*build-start"? \]\] && find [^|]*-name "libpromptpro_lib-\*\.rlib" -newer "?[^\s"]*build-start"? \| grep -q \. \|\| \{ echo "the app was not rebuilt from this revision" >&2; exit 1; \}/)
  })
})
