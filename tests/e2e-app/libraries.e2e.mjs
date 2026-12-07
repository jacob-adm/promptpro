// Library workflows, driven on the real app.
// Test names start with the workflow ID from docs/workflows.md.
import { after, before, test } from 'node:test'
import { launch, resetData, startDriver, stopDriver } from './app.mjs'

before(startDriver)
after(stopDriver)

const ADD = 'select[aria-label="Add a prompt to this library"]'

async function createPrompt(app, text) {
  await app.clickButton('New')
  await app.fill('#prompt-main-textarea', text)
  await app.clickCss('form button[type="submit"]')
  await app.seeText(text)
}

async function openLibrary(app, name) {
  await app.go('Libraries')
  await app.clickText(name)
  await app.find(ADD)
}

test('W-70 Create a library and add a prompt to it', async () => {
  resetData()
  const name = `Writing ${Date.now()}`
  const text = `Library prompt ${Date.now()}`
  let app = await launch()
  try {
    await createPrompt(app, text)
    await app.go('Libraries')
    await app.fill('#libraryName', name)
    await app.clickButton('Create Library')
    await openLibrary(app, name)
    await app.seeText('No prompts in this library yet')
    await app.choose(ADD, text)
    await app.step('the prompt is listed in the library', () => app.waitFor('prompt in library', `
      const list = document.querySelector('[aria-label="Prompts in this library"]')
      return !!list && list.innerText.includes(arguments[0])`, text))
    await app.quit()

    // The library and its prompt are still there after a restart.
    app = await launch()
    await openLibrary(app, name)
    await app.step('the prompt is still in the library', () => app.waitFor('prompt in library', `
      const list = document.querySelector('[aria-label="Prompts in this library"]')
      return !!list && list.innerText.includes(arguments[0])`, text))
  } finally {
    await app.quit()
  }
})

test('W-71 Remove a prompt from a library', async () => {
  resetData()
  const name = `Drafts ${Date.now()}`
  const text = `Remove me ${Date.now()}`
  let app = await launch()
  try {
    await createPrompt(app, text)
    await app.go('Libraries')
    await app.fill('#libraryName', name)
    await app.clickButton('Create Library')
    await openLibrary(app, name)
    await app.choose(ADD, text)
    // Toasts sit bottom-right over the Remove button, and in the unfocused test window their
    // timers never run out; let clicks pass through them as they would once they faded.
    await app.run(`document.querySelector('[data-sonner-toaster]').style.pointerEvents = 'none'`)
    await app.clickCss('[aria-label="Prompts in this library"] button[aria-label^="Remove"]')
    await app.seeText('No prompts in this library yet')
    await app.quit()

    // The prompt stays out of the library after a restart, and is not deleted.
    app = await launch()
    await openLibrary(app, name)
    await app.seeText('No prompts in this library yet')
    await app.go('Prompts')
    await app.seeText(text)
  } finally {
    await app.quit()
  }
})
