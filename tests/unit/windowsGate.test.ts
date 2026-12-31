import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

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
    expect(text).toMatch(/rc=0; wine "\$exe" --test-threads=1 "\$@" <\/dev\/null >\/tmp\/out\.log 2>&1 \|\| rc=\$\?/)
    expect(text).toContain('echo "no test result from $exe" >&2; exit 1')
    expect(text).toContain('[[ $rc -eq 0 ]] || { echo "$exe failed (exit $rc)" >&2; exit 1; }')
    expect(text.indexOf('ALL PASSED')).toBeGreaterThan(text.indexOf('done <target/windows-tests.txt'))
  })
})

// The loop is cut out of the script and run with a stand-in for wine that plays back prepared runs.
describe.skipIf(process.platform === 'win32')('the repeat rule of ci/windows/run.sh', () => {
  const crash = 'rosetta error: invalid gdt selector index 5\n'
  const passed: Run = ['test a ... ok\n\ntest result: ok. 1 passed\n', 0]
  const died: Run = [`test a ... ${crash}`, 5]
  const failed = (lines: string, ...names: string[]): Run => [
    `${lines}\nfailures:\n\n---- a stdout ----\nx\n\nfailures:\n${names.map(n => `    ${n}\n`).join('')}\ntest result: FAILED. 1 passed\n`,
    101,
  ]
  type Run = [output: string, exitCode: number]

  const play = (runs: Run[]) => {
    const dir = mkdtempSync(join(tmpdir(), 'windows-gate-'))
    try {
      const loop = text.slice(text.indexOf('      crash="'), text.indexOf('    done <target/windows-tests.txt'))
      runs.forEach(([output, code], i) => {
        writeFileSync(join(dir, `run${i}`), output)
        writeFileSync(join(dir, `code${i}`), String(code))
      })
      writeFileSync(join(dir, 'n'), '0')
      writeFileSync(join(dir, 'calls'), '')
      const wine = 'wine() { n=$(cat "$D/n"); echo $((n+1)) >"$D/n"; echo "$*" >>"$D/calls"; cat "$D/run$n"; return "$(cat "$D/code$n")"; }'
      const script = `set -euo pipefail\nexe=x.exe\n${wine}\n${loop.replaceAll('/tmp/out.log', '"$D/out.log"')}\necho "=== ALL PASSED"\n`
      const { status, stdout } = spawnSync('bash', ['-c', script], { env: { ...process.env, D: dir }, encoding: 'utf8' })
      const calls = readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n').map(c => c.replace('x.exe --test-threads=1', '').trim())
      return { ok: status === 0 && stdout.includes('ALL PASSED'), calls, stdout }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  it('repeats only the test that crashed, and says so', () => {
    const { ok, calls, stdout } = play([failed(`test b ... ok\ntest a ... ${crash} FAILED\n`, 'a'), passed])
    expect({ ok, calls }).toEqual({ ok: true, calls: ['', '--exact a'] })
    expect(stdout).toContain('retried: the emulator crashed; again: --exact a')
  })

  it('runs a program again from the start when it died with no result', () => {
    expect(play([died, passed])).toMatchObject({ ok: true, calls: ['', ''] })
    expect(play([died, failed('test a ... FAILED\n', 'a')])).toMatchObject({ ok: false, calls: ['', ''] })
  })

  it('never repeats a test that failed without the crash message, even next to a crash', () => {
    for (const run of [
      failed('test a ... FAILED\n', 'a'),
      failed(`test a ... ${crash} FAILED\ntest z ... FAILED\n`, 'a', 'z'),
      failed(`test a ... ${crash}ok\ntest z ... FAILED\n`, 'z'),
    ]) {
      expect(play([run, passed])).toMatchObject({ ok: false, calls: [''] })
    }
  })

  it('gives up after five repeats', () => {
    const { ok, calls } = play(Array(7).fill(failed(`test a ... ${crash} FAILED\n`, 'a')))
    expect({ ok, runs: calls.length }).toEqual({ ok: false, runs: 6 })
  })
})

describe('what the docs say about Windows', () => {
  const checklist = readFileSync('docs/RELEASE_CHECKLIST.md', 'utf8')
  const row = checklist.split('\n').find(l => l.startsWith('| Windows')) ?? ''

  it('the release checklist names the gate, says it runs under Wine, and still ships no Windows files', () => {
    expect(row).toContain('`ci/windows/run.sh . <commit>`')
    expect(row).toContain('Wine')
    expect(checklist).toMatch(/Wine is not Windows, and the gate never starts the app\./)
    expect(checklist).toMatch(/Ship no Windows files/)
  })

  it('the trial on a Windows machine is named, runs only on its own branch, keeps no installer and is not called a release test', () => {
    const workflow = readFileSync('.github/workflows/windows-trial.yml', 'utf8')
    expect(checklist).toContain('`.github/workflows/windows-trial.yml`')
    expect(checklist).toMatch(/no release test: Windows 10 and 11, the browser extension and pictures have not been tried/)
    expect(workflow).toMatch(/on:\n {2}push:\n {4}branches: \[windows-trial\]\n\npermissions:\n {2}contents: read\n/)
    expect(workflow.match(/^ +path: (?!\|).*$/gm)).toEqual(['          path: windows-trial/'])
    // The build folder is cached, so the installer has to leave it first.
    const moved = workflow.indexOf('mv src-tauri/target/release/bundle ../installer')
    expect(moved).toBeGreaterThan(workflow.indexOf('tauri build'))
    expect(moved).toBeLessThan(workflow.indexOf('actions/cache/save'))
    expect(readFileSync('tests/windows/trial.ps1', 'utf8')).toContain('if (-not $env:GITHUB_ACTIONS) { throw')
  })
})
