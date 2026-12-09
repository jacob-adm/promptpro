import { describe, expect, it } from 'vitest'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

// Two macOS gate runs at once share the one Dock and fail each other's checks, and two Linux or end-to-end runs
// share one cargo target volume, so one could test the other's app. Each run.sh takes a lock (ci/lock.sh).
// These tests run the real lock functions in separate bash processes.
const lockScript = resolve('ci/lock.sh')

// A bash process that takes the lock, appends "<name> start" and "<name> end" to the log around a pause, and
// releases the lock on exit as run.sh does.
function run(lock: string, log: string, name: string, pause: number) {
  const script = `source "${lockScript}"; trap 'gate_unlock "${lock}"' EXIT; gate_lock "${lock}" "macOS gate"
    echo "${name} start" >>"${log}"; sleep ${pause}; echo "${name} end" >>"${log}"`
  const child = spawn('bash', ['-c', script])
  let output = ''
  child.stdout.on('data', d => { output += d })
  const done = new Promise<string>(ok => child.on('exit', () => ok(output)))
  return { done }
}

const until = async (check: () => boolean) => {
  for (let i = 0; i < 100 && !check(); i++) await new Promise(r => setTimeout(r, 50))
  expect(check()).toBe(true)
}

describe('gate lock', () => {
  it('makes a second run wait, say that it is waiting, and run after the first ends', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gate-lock-'))
    const lock = join(dir, 'lock'), log = join(dir, 'log')
    const first = run(lock, log, 'first', 2)
    await until(() => existsSync(log))
    const second = run(lock, log, 'second', 0)
    const [, said] = await Promise.all([first.done, second.done])
    expect(readFileSync(log, 'utf8').trim().split('\n')).toEqual(['first start', 'first end', 'second start', 'second end'])
    expect(said).toMatch(/^waiting for another macOS gate run \(process \d+\) to finish$/m)
    expect(existsSync(lock)).toBe(false)
  }, 20000)

  it('takes over a lock whose owner is no longer running', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gate-lock-'))
    const lock = join(dir, 'lock'), log = join(dir, 'log')
    const gone = spawnSync('bash', ['-c', 'echo $$']).stdout.toString().trim()
    mkdirSync(lock)
    writeFileSync(join(lock, 'pid'), gone)
    const said = await run(lock, log, 'next', 0).done
    expect(readFileSync(log, 'utf8')).toBe('next start\nnext end\n')
    expect(said).toBe('')
  }, 20000)

  it('leaves a lock alone that another run holds', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gate-lock-'))
    const lock = join(dir, 'lock')
    mkdirSync(lock)
    writeFileSync(join(lock, 'pid'), String(process.pid))
    spawnSync('bash', ['-c', `source "${lockScript}"; gate_unlock "${lock}"`])
    expect(readFileSync(join(lock, 'pid'), 'utf8')).toBe(String(process.pid))
  })

  it('creates the folder that holds the lock, so a missing cache folder never means waiting forever', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gate-lock-'))
    const lock = join(dir, 'not', 'yet', 'there', 'lock')
    const r = spawnSync('bash', ['-c', `source "${lockScript}"; gate_lock "${lock}"; cat "${lock}/pid"; gate_unlock "${lock}"`], { timeout: 5000 })
    expect(r.status).toBe(0)
    expect(r.stdout.toString().trim()).toMatch(/^\d+$/)
    expect(existsSync(lock)).toBe(false)
  })

  it('is taken by ci/macos/run.sh before the build and released when the run exits', () => {
    const text = readFileSync('ci/macos/run.sh', 'utf8')
    expect(text).toContain('source "$(dirname "$0")/../lock.sh"')
    expect(text).toContain('promptpro-ci-macos.lock')
    expect(text.indexOf('gate_lock "$lock"')).toBeGreaterThan(-1)
    expect(text.indexOf('gate_lock "$lock"')).toBeLessThan(text.indexOf('npx tauri build'))
    expect(text).toMatch(/trap '[^']*gate_unlock "\$lock"' EXIT/)
  })

  it.each(['ci/linux/run.sh', 'ci/e2e/run.sh'])('is taken by %s, the same lock for both, before Docker runs, and released on exit', file => {
    const text = readFileSync(file, 'utf8')
    expect(text).toContain('source "$here/../lock.sh"')
    expect(text).toContain('lock="$(gate_lock_dir)/promptpro-ci-docker.lock"')
    expect(text.indexOf('gate_lock "$lock"')).toBeGreaterThan(-1)
    expect(text.indexOf('gate_lock "$lock"')).toBeLessThan(text.indexOf('docker run'))
    expect(text).toMatch(/trap '[^']*gate_unlock "\$lock"' EXIT/)
  })
})

// Cargo never trims a build cache, and the gates' caches filled the disk within two days. Each gate checks its own
// cache while it holds its lock and removes it when it is over PROMPTPRO_CI_CACHE_MB.
describe('gate build cache limit', () => {
  const trim = (dir: string, limitMb: string) =>
    spawnSync('bash', ['-euo', 'pipefail', '-c', `source "${lockScript}"; gate_trim_dir "${dir}"; echo done`],
      { env: { ...process.env, PROMPTPRO_CI_CACHE_MB: limitMb } })
  const cache = (bytes: number) => {
    const dir = join(mkdtempSync(join(tmpdir(), 'gate-cache-')), 'target')
    mkdirSync(dir)
    writeFileSync(join(dir, 'build.bin'), Buffer.alloc(bytes, 1))
    return dir
  }

  it('removes a cache over the limit and says how large it was', () => {
    const dir = cache(3 * 1024 * 1024)
    const r = trim(dir, '1')
    expect(r.status).toBe(0)
    expect(r.stdout.toString()).toMatch(/^build cache .*target is 3 MB, over the 1 MB limit: removing it, this run builds from scratch\ndone\n$/)
    expect(existsSync(dir)).toBe(false)
  })

  it('keeps a cache within the limit and says nothing', () => {
    const dir = cache(200 * 1024)
    const r = trim(dir, '1')
    expect(r.status).toBe(0)
    expect(r.stdout.toString()).toBe('done\n')
    expect(existsSync(join(dir, 'build.bin'))).toBe(true)
  })

  it('keeps a cache under the default limit of 20480 MB', () => {
    const dir = cache(3 * 1024 * 1024)
    const env = { ...process.env }; delete env.PROMPTPRO_CI_CACHE_MB
    const r = spawnSync('bash', ['-c', `source "${lockScript}"; gate_trim_dir "${dir}"; gate_cache_limit_mb`], { env })
    expect(r.stdout.toString()).toBe('20480\n')
    expect(existsSync(dir)).toBe(true)
  })

  it('does nothing when there is no cache yet', () => {
    const r = trim(join(tmpdir(), 'gate-cache-never-made'), '1')
    expect(r.status).toBe(0)
    expect(r.stdout.toString()).toBe('done\n')
  })

  it.each([
    ['ci/linux/run.sh', 'gate_trim_volume promptpro-ci-target promptpro-ci-linux', 'docker run'],
    ['ci/e2e/run.sh', 'gate_trim_volume promptpro-ci-target promptpro-ci-e2e', 'docker run'],
    ['ci/windows/run.sh', 'gate_trim_volume promptpro-ci-windows-target promptpro-ci-windows', 'docker run'],
    ['ci/macos/run.sh', 'gate_trim_dir "$CARGO_TARGET_DIR"', 'npx tauri build'],
  ])('%s checks its own cache after taking its lock and before it builds', (file, call, build) => {
    const text = readFileSync(file, 'utf8')
    expect(text.indexOf(call)).toBeGreaterThan(text.indexOf('gate_lock "$lock"'))
    expect(text.indexOf(call)).toBeLessThan(text.indexOf(build))
  })
})
