// The window's content security policy, checked on the real, built app.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { launch, resetData, startDriver, stopDriver } from './app.mjs'

before(startDriver)
after(stopDriver)

test('security: the window blocks injected script and evaluated code', async () => {
  resetData()
  const app = await launch()
  try {
    await app.step('the app has rendered', () => app.waitFor('the navigation', 'return !!document.querySelector("nav")'))
    const result = await app.step('inject an inline script and evaluate a string', () => app.run(`
      const violations = []
      document.addEventListener('securitypolicyviolation', e => violations.push(e.violatedDirective))
      window.__injected = false
      const s = document.createElement('script')
      s.textContent = 'window.__injected = true'
      document.head.appendChild(s)
      let evaluated
      try { evaluated = new Function('return "ran"')() } catch (e) { evaluated = e.name }
      return new Promise(r => setTimeout(() => r({ injected: window.__injected, evaluated, violations }), 200))`))
    assert.equal(result.injected, false, 'an inline script ran in the window')
    assert.notEqual(result.evaluated, 'ran', 'new Function ran in the window')
    assert.ok(result.violations.some(v => v.startsWith('script-src')), `no script-src violation reported: ${JSON.stringify(result)}`)
  } finally {
    await app.quit()
  }
})
