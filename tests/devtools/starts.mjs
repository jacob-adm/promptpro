// Temporary: starts the tab many times and prints each step of a start that got no answer.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
const exe = [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].map(p => `${p}/Google/Chrome/Application/chrome.exe`).find(existsSync)
const queue = Array.from({ length: Number(process.argv[2]) }, (_, i) => i % 13 + 1)
let bad = 0, n = 0
const one = part => new Promise(done => { let out = ''; const p = spawn(process.execPath, ['tests/devtools/run.mjs', 'chrome', String(part)], { env: { E2E_CHROME: exe, ...process.env } }); for (const s of [p.stdout, p.stderr]) s.on('data', d => { out += d }); p.on('close', () => done(out)) })
await Promise.all([0, 1].map(async () => { while (queue.length) { const out = await one(queue.shift()); n++; if (!out.includes('START OK')) { bad++; console.log(`--- BAD start\n${out}`) } else if (n < 3) console.log(`--- good start\n${out}`) } }))
console.log(`starts ${n}, without an answer ${bad}`)
