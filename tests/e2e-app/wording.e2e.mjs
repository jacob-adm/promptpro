// Consistency of the words and numbers on screen, checked on the real, built app.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { launch, resetData, startDriver, stopDriver } from './app.mjs'

before(startDriver)
after(stopDriver)

const text = (app, css) => app.run(`return [...document.querySelectorAll(arguments[0])].map(e => e.textContent.trim())`, css)

test('wording: variable counts, clip numbers and palette rows agree with each other', async () => {
  resetData()
  const app = await launch()
  try {
    const contextId = (await app.ipc('get_contexts')).ok[0].id
    // {{clipboard}} is filled in by the app, so it is not a variable to fill in; {{name}} is, once.
    await app.ipc('create_prompt', { input: { text: 'Greet {{name}} and {{name}} again:\n\n{{clipboard}}', category: 'Writing', contextId } })
    // The window loaded its prompt list at start; reload so it shows the prompt made above.
    await app.run('location.reload(); return true')
    await app.waitFor('the app after reload', `return !!document.querySelector('nav[aria-label="Main"]')`)
    await app.go('Prompts')
    await app.step('the prompt card counts one variable', () => app.waitFor('"1 var"', `
      return [...document.querySelectorAll('span')].some(s => s.textContent.trim() === '1 var')`))
    await app.go('Clip queue')
    for (const t of ['first clip', 'second clip', 'third clip']) {
      await app.fill('textarea[placeholder^="Type or paste"]', t)
      await app.clickButton('Add to queue')
    }
    const badges = `return [...document.querySelectorAll('span.rounded-full.font-mono')].map(e => e.textContent.trim()).filter(t => /^\\d+$/.test(t))`
    await app.step('three clip badges are shown', () => app.waitFor('three badges', `${badges.replace('return ', 'return (')}).length === 3`))
    assert.deepEqual(await app.run(badges), ['3', '2', '1'], 'oldest first: the bottom clip is pasted next, so it is clip 1')

    await app.press('body', 'k', { ctrlKey: true })
    await app.find('input[placeholder^="Type a command"]')
    const page = await app.run('return document.body.innerText')
    assert.match(page, /Clip 1 in the queue • Press 1 to copy/)
    assert.doesNotMatch(page, /#0\b/, 'a clip numbered from 0')
    assert.doesNotMatch(page, /•\s*•/, 'an empty field between separators')
    assert.match(page, /Writing • Click to edit/)
    await app.press('input[placeholder^="Type a command"]', 'Escape')
    await app.go('Prompts')

    await app.clickText('Greet {{name}}')
    await app.clickButton('Live Preview')
    const labels = await text(app, 'label')
    assert.deepEqual(labels.filter(l => /^\{\{.*\}\}$/.test(l)), ['{{name}}'], `playground variables: ${JSON.stringify(labels)}`)
  } finally {
    await app.quit()
  }
})
