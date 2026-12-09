import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

// The Windows gate compiles a committed revision for Windows and runs its Rust tests under Wine. It must test
// the revision it was given, run every test binary cargo built, and never be described as a run on Windows.
const text = readFileSync('ci/windows/run.sh', 'utf8')

describe('ci/windows/run.sh', () => {
  it('extracts the revision with the current file time and takes its own lock before Docker runs', () => {
    expect(text).toMatch(/git -C "\$repo" archive "\$ref" \| tar -xm -C "\$work"/)
    expect(text).toContain('lock="$(gate_lock_dir)/promptpro-ci-windows.lock"')
    expect(text.indexOf('gate_lock "$lock"')).toBeLessThan(text.indexOf('docker run'))
    expect(text).toMatch(/trap '[^']*gate_unlock "\$lock"' EXIT/)
  })

  it('builds the app, the helper, the CLI and the test binaries for the MSVC target, and fails on a binary that was not rebuilt', () => {
    expect(text).toContain('target=x86_64-pc-windows-msvc')
    expect(text).toContain('cargo xwin build -q --target $target')
    expect(text).toContain('cargo xwin test --no-run --target $target')
    expect(text).toMatch(/for exe in promptpro\.exe promptpro-host\.exe promptpro-cli\.exe; do/)
    expect(text).toMatch(/-nt \/tmp\/build-start \]\] \|\| \{ echo "\$exe was not rebuilt from this revision" >&2; exit 1; \}/)
  })

  it('runs both containers under a hard memory limit, swap included, and the build with at most four cargo jobs', () => {
    const runs = text.split('\n').filter(l => l.startsWith('docker run'))
    expect(runs).toHaveLength(2)
    for (const run of runs) {
      const limit = run.match(/--memory=(\d+g)/)?.[1]
      expect(limit).toBeDefined()
      expect(run).toContain(`--memory-swap=${limit}`)
    }
    expect(runs[0]).toContain('--memory=6g')
    expect(runs[0]).toContain('-e CARGO_BUILD_JOBS=4')
    expect(runs[1]).toContain('--memory=2g')
  })

  it('runs each test binary cargo named under Wine and fails when one fails or prints no result', () => {
    expect(text).toContain('grep -o "target/[^)]*\\.exe" /tmp/tests.log >target/windows-tests.txt')
    expect(text).toContain('done <target/windows-tests.txt')
    // One test at a time: parallel CLI tests crash Wine under Docker's x86 emulation on Apple Silicon.
    expect(text).toMatch(/rc=0; wine "\$exe" --test-threads=1 <\/dev\/null >\/tmp\/out\.log 2>&1 \|\| rc=\$\?/)
    expect(text).toContain('echo "no test result from $exe" >&2; exit 1')
    expect(text).toContain('[[ $rc -eq 0 ]] || { echo "$exe failed (exit $rc)" >&2; exit 1; }')
    expect(text.indexOf('ALL PASSED')).toBeGreaterThan(text.indexOf('done <target/windows-tests.txt'))
  })
})

describe('what the docs say about Windows', () => {
  const checklist = readFileSync('docs/RELEASE_CHECKLIST.md', 'utf8')
  const row = checklist.split('\n').find(l => l.startsWith('| Windows')) ?? ''

  it('the release checklist names the gate, says it runs under Wine, and still ships no Windows files', () => {
    expect(row).toContain('`ci/windows/run.sh . <commit>`')
    expect(row).toContain('Wine')
    expect(checklist).toMatch(/app has never been started on Windows/)
    expect(checklist).toMatch(/Ship no Windows files/)
  })
})
