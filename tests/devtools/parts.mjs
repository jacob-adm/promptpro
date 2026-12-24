// Runs the thirteen parts of run.mjs, `atOnce` at a time, the longest first, and returns what each printed
// and its exit code, in the order of the parts. A part starts as soon as another one has ended.
import { spawn } from 'node:child_process'

const one = (browser, part, env) => new Promise(done => {
  let out = ''
  const p = spawn(process.execPath, ['tests/devtools/run.mjs', browser, String(part)], { env: { ...process.env, ...env } })
  for (const s of [p.stdout, p.stderr]) s.on('data', d => { out += d })
  p.on('close', code => done({ code, out: `${browser}, part ${part}\n${out}` }))
})

export async function parts(browser, env = {}, atOnce = 2) {
  const queue = [13, 3, 5, 9, 10, 6, 7, 8, 12, 11, 2, 1, 4], done = []
  const lane = async () => { while (queue.length) { const n = queue.shift(); done[n - 1] = await one(browser, n, env) } }
  await Promise.all(Array.from({ length: atOnce }, lane))
  return done
}
