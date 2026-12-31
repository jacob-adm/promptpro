// Starts the installed programs directly and prints how they end. A temporary measurement.
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
const dir = join(process.env.LOCALAPPDATA, 'PromptPro')
const body = Buffer.from('{"type":"ping"}')
const head = Buffer.alloc(4)
head.writeUInt32LE(body.length)
const system = { ...process.env, PATH: 'C:\\Windows\\System32;C:\\Windows', Path: 'C:\\Windows\\System32;C:\\Windows' }
const run = (label, exe, args, options) => {
  const r = spawnSync(join(dir, exe), args, { timeout: 15000, ...options })
  console.log(`${process.argv[2]} | ${label} | ${r.status === null ? r.error : '0x' + r.status.toString(16)} | ${(r.stdout ?? '').toString().slice(0, 80).replace(/[^ -~]/g, '.')} | ${(r.stderr ?? '').toString().slice(0, 200)}`)
}
const input = Buffer.concat([head, body])
run('helper', 'promptpro-host.exe', [], { input })
run('helper, only the system folders on PATH', 'promptpro-host.exe', [], { input, env: system })
run('helper, started in its own folder', 'promptpro-host.exe', [], { input, cwd: dir })
run('helper, no console window', 'promptpro-host.exe', [], { input, windowsHide: true })
run('command line', 'promptpro-cli.exe', ['--version'], {})
