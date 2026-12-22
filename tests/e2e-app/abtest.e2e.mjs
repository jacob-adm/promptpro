// A/B testing workflows, driven on the real app.
// Test names start with the workflow ID from docs/workflows.md.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { launch, resetData, startDriver, stopDriver } from './app.mjs'

before(startDriver)
after(stopDriver)

// Each variant's results, as shown in its own block of the Results Summary.
const SUMMARY = `
  const text = v => (document.querySelector('section[aria-label="Results for ' + v + '"]') || {}).innerText || ''
  return /win\\s*2/.test(text('Say hello')) && /win\\s*1/.test(text('Say hi')) && /loss\\s*1/.test(text('Say hi'))
    && !/loss/.test(text('Say hello'))`

test('W-75 Create an experiment with two variants and log results', async () => {
  resetData()
  const name = `Greeting test ${Date.now()}`
  let app = await launch()
  try {
    await app.go('A/B testing')
    await app.fill('input[placeholder="Enter experiment name..."]', name)
    await app.clickButton('Create Experiment')
    await app.clickText(name)
    for (const text of ['Say hello', 'Say hi']) {
      await app.fill('#variantText', text)
      await app.clickButton('Add Variant')
      await app.seeText(text)
    }
    for (const [label, result] of [['Say hello', 'win'], ['Say hi', 'loss'], ['Say hello', 'win'], ['Say hi', 'win']]) {
      await app.choose('#variant', label)
      await app.replace('#result', result)
      await app.clickButton('Log Result')
    }
    await app.seeText('Results Summary')
    await app.step('summary counts per variant: hello win 2, hi win 1 loss 1', () => app.waitFor('per-variant counts', SUMMARY))
    await app.quit()

    // The experiment, its variants and results are still there after a restart.
    app = await launch()
    await app.go('A/B testing')
    await app.clickText(name)
    await app.seeText('Say hello')
    await app.seeText('Say hi')
    await app.step('summary survives a restart', () => app.waitFor('per-variant counts', SUMMARY))
  } finally {
    await app.quit()
  }
})

test('W-139 Pick the answers of a saved comparison without being told which prompt wrote them, across a restart, and get a result', async () => {
  resetData()
  const model = createServer((req, res) => {
    let body = ''
    req.on('data', (d) => (body += d))
    req.on('end', () => res.end(JSON.stringify({ message: { content: body.includes('in one line') ? 'Short answer' : 'Rambling answer' } })))
  })
  await new Promise((r) => model.listen(0, '127.0.0.1', r))
  const env = { ...process.env, OLLAMA_HOST: `127.0.0.1:${model.address().port}` }
  delete env.PROMPTPRO_DB_PATH
  // Not spawnSync: the stand-in model answers from this process.
  const cli = (args, input = '') => new Promise((done, fail) => {
    const p = spawn(join(dirname(resolve(process.env.PROMPTPRO_BIN ?? 'src-tauri/target/debug/prompt-pro')), 'promptpro-cli'), args, { env })
    let said = ''
    p.stdout.on('data', (d) => (said += d))
    p.stderr.on('data', (d) => (said += d))
    p.on('close', (code) => (code === 0 ? done(said.trim()) : fail(new Error(said))))
    p.stdin.end(input)
  })
  const dir = mkdtempSync(join(tmpdir(), 'compare-'))
  const files = [1, 2, 3, 4, 5, 6].map((n) => join(dir, `input${n}`))
  files.forEach((f, n) => writeFileSync(f, `text number ${n}`))
  const pick = async (app, n) => {
    await app.seeText(`Input ${n} of 6: input${n}`)
    const first = await app.run(`return document.querySelector('section[aria-label="Answer 1"]').innerText`)
    await app.clickButton(first.includes('Short') ? 'Answer 1 is better' : 'Answer 2 is better')
  }
  let app = await launch()
  try {
    await app.go('A/B testing')
    await app.seeText('No comparisons yet')
    const a = await cli(['add'], 'Explain this:\n{{clipboard}}')
    const b = await cli(['add'], 'Explain this in one line:\n{{clipboard}}')
    assert.match(await cli(['compare', a, b, '--model', 'ollama:tiny', '--save', ...files.flatMap((f) => ['--input', f])]), /Saved/)
    await app.run(`window.dispatchEvent(new Event('focus'))`)
    await app.clickText('Explain this: or Explain this in one line:')
    for (const n of [1, 2, 3]) await pick(app, n)
    await app.seeText('Input 4 of 6')
    assert.equal(await app.run(`return document.body.innerText.includes('Prompt A')`), false)
    await app.quit()

    app = await launch()
    await app.go('A/B testing')
    await app.seeText('3 of 6 picked')
    await app.clickText('Explain this: or Explain this in one line:')
    for (const n of [4, 5, 6]) await pick(app, n)
    await app.seeText('Prompt B, picked 6 of 6: Explain this in one line:')
    await app.seeText('B is better on these inputs')
    await app.clickButton('Delete comparison')
    await app.clickButton('Yes, delete')
    await app.seeText('No comparisons yet')
  } finally {
    model.close()
    await app.quit()
  }
})
