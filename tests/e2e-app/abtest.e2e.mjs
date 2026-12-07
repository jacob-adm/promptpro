// A/B testing workflows, driven on the real app.
// Test names start with the workflow ID from docs/workflows.md.
import { after, before, test } from 'node:test'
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
