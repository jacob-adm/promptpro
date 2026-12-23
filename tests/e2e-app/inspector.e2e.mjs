// Text inspector workflows, driven on the real app.
// Test names start with the workflow ID from docs/workflows.md.
import { after, before, test } from 'node:test'
import { launch, resetData, startDriver, stopDriver, writeClipboard } from './app.mjs'

before(startDriver)
after(stopDriver)

const TEXT = 'textarea[placeholder="Paste or type text to inspect..."]'

/** Waits until the metric card labelled `label` shows `value`. */
async function seeStat(app, label, value) {
  await app.step(`${label} shows ${value}`, () => app.waitFor(`${label} = ${value}`, `
    const l = [...document.querySelectorAll('span')].find(s => s.innerText.trim().toLowerCase() === arguments[0].toLowerCase())
    return !!l && l.nextElementSibling && l.nextElementSibling.innerText.trim() === arguments[1]`, label, value))
}

async function openInspector(text) {
  resetData()
  const app = await launch()
  await app.go('Text inspector')
  await app.fill(TEXT, text)
  return app
}

test('W-40 Count characters, words and tokens of pasted text', async () => {
  // 21 + 1 + 11 = 33 characters, 6 words, 2 lines, 28 non-space, ceil(33 / 4) = 9 tokens.
  const app = await openInspector('Hello brave new world\nsecond line')
  try {
    await seeStat(app, 'Characters', '33')
    await seeStat(app, 'Non-Space', '28')
    await seeStat(app, 'Words', '6')
    await seeStat(app, 'Lines', '2')
    await seeStat(app, 'Est. LLM Tokens', '~9')
  } finally {
    await app.quit()
  }
})

test('W-41 Transform text (sort, dedupe, JSON, URL encode)', async () => {
  const app = await openInspector('pear\napple\npear\nfig')
  try {
    await app.clickButton('Dedup Lines')
    await app.seeValue(TEXT, 'pear\napple\nfig')
    await app.clickButton('Sort Lines (A-Z)')
    await app.seeValue(TEXT, 'apple\nfig\npear')
    await app.clickButton('Sort Lines (Z-A)')
    await app.seeValue(TEXT, 'pear\nfig\napple')

    await app.replace(TEXT, '{"a":1,"b":[2]}')
    await app.clickButton('Prettify JSON')
    await app.seeValue(TEXT, '{\n  "a": 1,\n  "b": [\n    2\n  ]\n}')
    await app.clickButton('Minify JSON')
    await app.seeValue(TEXT, '{"a":1,"b":[2]}')

    await app.replace(TEXT, 'a b&c=d')
    await app.clickButton('URL Encode')
    await app.seeValue(TEXT, 'a%20b%26c%3Dd')
    // The encoded text resembles a password, and the warning about it moves the buttons down.
    await app.seeText('This text looks like it contains a secret')
    await app.clickButton('URL Decode')
    await app.seeValue(TEXT, 'a b&c=d')
  } finally {
    await app.quit()
  }
})

test('W-42 Warn when text looks like a secret', async () => {
  const app = await openInspector('just an ordinary sentence')
  try {
    await app.neverText('looks like it contains a secret')
    // Built at run time so the source holds no key-shaped string.
    await app.replace(TEXT, `key = ${'AKIA' + 'IOSFODNN7EXAMPLE'}`)
    await app.seeText('This text looks like it contains a secret')
    await app.seeText('AWS Access Key')
  } finally {
    await app.quit()
  }
})

test('W-119 Paste the clipboard into the text inspector', async () => {
  const text = `deploy notes\nregion=eu-west-1 ${Date.now()}`
  resetData()
  const app = await launch()
  try {
    await app.go('Text inspector')
    writeClipboard(text)
    await app.clickButton('Paste Clipboard')
    await app.seeValue(TEXT, text)
  } finally {
    await app.quit()
  }
})
