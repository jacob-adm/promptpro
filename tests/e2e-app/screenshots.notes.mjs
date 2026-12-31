// What each screenshot shows and what its markers point at, for tests/e2e-app/screenshots.shots.mjs.
// `at` finds the control (see FIND there); `title` and `text` are the key beside the annotated copy,
// worded after the manual page named in `subtitle`'s screen.
//
// Shots run in this order in each theme, and each setup starts from where the one before left off.
// The palette needs the clips the clip-queue shot adds, so it comes after it.

const sleep = ms => new Promise(r => setTimeout(r, ms))

async function addToQueue(app, texts) {
  // The queue survives the reload between the two themes, so clips may already be there.
  if (await app.run('return document.body.innerText.includes(arguments[0])', texts[0])) return
  for (const t of texts) {
    await app.fill('textarea[placeholder^="Type or paste"]', t)
    await app.clickButton('Add to queue')
  }
}

/** The Prompts page as it opens: nothing selected, the list unfiltered, a blank editor. */
async function freshPrompts(app) {
  await app.go('Inbox')
  await app.go('Prompts')
  await app.find('#prompt-main-textarea')
}

/** Opens the prompt whose first line is `title` in the editor. */
async function openPrompt(app, title) {
  await freshPrompts(app)
  await app.clickText(title)
  await app.waitFor(`"${title}" in the editor`, `return document.querySelector('#prompt-main-textarea')?.value.startsWith(arguments[0])`, title)
}

/** Saves one checkpoint of the open prompt with the editor's own button, unless it has one (the shot runs
 * once per theme). Done in the editor because it keeps the versions it loaded when the prompt was opened. */
async function checkpoint(app, title, notes) {
  const prompt = (await app.ipc('get_prompts')).ok.find(p => p.text.startsWith(title))
  if ((await app.ipc('get_prompt_versions', { promptId: prompt.id })).ok.length) return
  await app.fill('#prompt-notes', notes)
  await app.clickButton('Checkpoint Version')
}

/** One Switch by app rule, so Settings shows what a rule looks like. Setting it again changes nothing. */
async function terminalRule(app) {
  const work = (await app.ipc('get_contexts')).ok.find(c => c.name === 'Work')
  await app.ipc('set_app_context', { input: { app: 'Terminal', contextId: work.id, method: 'type' } })
}

/** A few logged results for the A/B test, once, so the Results Summary has something to count. */
async function abResults(app) {
  const [ab] = (await app.ipc('get_experiments')).ok
  if ((await app.ipc('get_experiment_stats', { experimentId: ab.id })).ok.length) return
  const variants = (await app.ipc('get_experiment_variants', { experimentId: ab.id })).ok
  const short = variants.find(v => v.text.startsWith('Find the bugs'))
  const long = variants.find(v => v !== short)
  for (const [variant, result] of [[long, 'Found all 3 bugs'], [long, 'Found all 3 bugs'], [short, 'Found all 3 bugs'], [short, 'Found 2 of 3 bugs']]) {
    await app.ipc('log_experiment_result', { input: { variantId: variant.id, result } })
  }
}

// The capture scrolls to the top, so a page taller than the window is shown whole by growing the window
// to the page's height (as visual.e2e.mjs does for its full-page images); the teardown puts it back.
let normalSize
async function wholePage(app) {
  normalSize = await app.run('return [innerWidth, innerHeight]')
  // Grow until the page fits: the window's own size can differ from the page's, and the page can grow as it lays out.
  for (let i = 0; i < 6; i++) {
    // The page's scroll height fell short of its last section, so the lowest content in <main> counts too. Only
    // innermost elements: the page's outer frame is always as tall as the window.
    const [inner, outer, need] = await app.run(`const low = Math.max(0, ...[...document.querySelectorAll('main *')].filter(e => !e.childElementCount && e.getClientRects().length).map(e => e.getBoundingClientRect().bottom + scrollY))
      return [innerHeight, outerHeight, Math.ceil(Math.max(document.documentElement.scrollHeight, low + 24))]`)
    if (inner >= need) return
    await app.resize(normalSize[0], Math.max(outer, inner) + need - inner)
    await sleep(300)
  }
  throw new Error('the window did not grow to the height of the page')
}
async function windowBack(app) {
  await app.resize(...normalSize)
  await app.waitFor('the window back to its size', 'return innerHeight === arguments[0]', normalSize[1])
}

const PALETTE = 'input[placeholder^="Type a command"]'
const DECK_SEARCH = 'input[aria-label="Search prompts"]'

export const SHOTS = [
  {
    name: 'navigation',
    title: 'The bar at the top',
    subtitle: 'The bar at the top of the window opens every page.',
    setup: async app => { await app.go('Prompts'); await app.clickButton('More'); await app.find('#nav-more') },
    teardown: async app => { await app.press('body', 'Escape') },
    notes: [
      { at: { css: 'nav[aria-label="Main"]' }, title: 'Pages', text: 'Prompts, Inbox, Clip queue and Settings are always in the bar.' },
      { at: { css: '#nav-more' }, title: 'More', text: 'Holds Text inspector, Libraries, A/B testing and Privacy.' },
      { at: { text: 'Palette:', closest: 'button' }, title: 'Command palette', text: 'Opens the command palette. Ctrl+K does the same, or Cmd+K on macOS.' },
      { at: { text: 'Toggle color scheme' }, title: 'Light and dark', text: 'Switches between the light and the dark look.' },
    ],
  },
  {
    name: 'prompts',
    title: 'Prompts',
    subtitle: 'Create, find and organise your prompts.',
    setup: async app => {
      await openPrompt(app, 'Polite follow-up')
      await app.waitFor('the prompt hotkey', `return !document.querySelector('[aria-label="Record global hotkey"]')?.innerText.startsWith('None')`)
    },
    notes: [
      { at: { text: 'New context name', closest: 'details' }, title: 'Contexts', text: 'Add a context by name. Prompts you create while it is active are saved in it.' },
      { at: { text: 'Search prompts' }, title: 'Search prompts', text: 'Type to filter the list by text.' },
      { at: { text: 'New', closest: 'button' }, title: 'New', text: 'Opens a blank prompt in the editor.' },
      { at: { text: 'All', up: 2 }, title: 'Categories', text: 'Click Favorites to list only your favourites, or a category to list its prompts.' },
      { at: { css: '.ring-1 [aria-label="Copy, filled in"]', up: 1 }, title: 'Card buttons', text: 'Move to another category, favourite, copy as written, copy filled in, or delete.' },
      { at: { css: 'input[placeholder="test value..."]', closest: '.rounded-xl' }, title: 'Blanks', text: '{{name}} and {{topic}} are blanks. The Command Deck asks for each one before it inserts the prompt.' },
      { at: { text: 'Record global hotkey', up: 2 }, title: 'Global hotkey', text: 'Ctrl+Alt+F inserts this prompt in any app, after asking for its blanks. Click the field to change it.' },
    ],
  },
  {
    name: 'prompt-history',
    title: 'Saving and history',
    subtitle: 'Save a prompt, keep checkpoints of it and put an older version back.',
    setup: async app => {
      await openPrompt(app, 'Polite follow-up')
      await checkpoint(app, 'Polite follow-up', 'First draft')
      // The editor scrolls inside its own panel: open History and show the bottom of the form. A closed
      // <details> hides its list, so it is opened before the checkpoint is looked for.
      await app.run(`document.querySelector('[data-testid="editor-column"] details.text-sm').open = true; return true`)
      await app.find('[data-testid="editor-column"] details.text-sm li')
      // The preview under the form arrives a moment later and makes the form taller: scroll once it is there.
      await app.waitFor('the preview under the form', `return [...document.querySelectorAll('[data-testid="editor-column"] div.whitespace-pre-wrap')].some(e => e.textContent.includes('Write a short'))`)
      await app.run(`
        const body = document.querySelector('#prompt-main-textarea').closest('.overflow-y-auto')
        body.scrollTop = body.scrollHeight
        return true`)
      await app.waitFor('the save buttons in view', `const b = [...document.querySelectorAll('button')].find(b => b.innerText.trim() === 'Checkpoint Version')
        const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight`)
    },
    notes: [
      { at: { css: '#prompt-notes' }, title: 'Checkpoint note', text: 'An optional note, saved with the next checkpoint.' },
      { at: { css: '[data-testid="editor-column"] details.text-sm' }, title: 'History', text: 'The saved versions of this prompt. Restore puts one back in the editor.' },
      { at: { text: 'Copy result', closest: '.space-y-2' }, title: 'Live preview', text: 'The prompt filled in as it will be inserted. Copy result copies that text.' },
      { at: { text: 'Update Prompt' }, title: 'Update Prompt', text: 'Saves your changes, including a version you restored.' },
      { at: { text: 'Checkpoint Version' }, title: 'Checkpoint Version', text: 'Saves the text as it is now as a version, with the note above.' },
    ],
  },
  {
    name: 'new-prompt',
    title: 'New prompt',
    subtitle: 'Write a prompt, give it a category and a context, and create it.',
    setup: async app => {
      await freshPrompts(app)
      await app.clickButton('New')
      await app.run(`document.querySelector('[data-testid="editor-column"] details').open = true; return true`)
    },
    notes: [
      { at: { css: '[data-testid="editor-column"] details' }, title: 'Insert a variable or code', text: 'Each button inserts a token at the cursor. Rest the pointer on one to see what it does.' },
      { at: { text: 'Help: Variables and code' }, title: 'Help', text: 'Explains the tokens. The ? buttons stay on when hover tooltips are turned off.' },
      { at: { text: 'Check text', closest: 'button' }, title: 'Check text', text: 'Opens the text in the Text inspector to clean it up or transform it.' },
      { at: { css: '#prompt-main-textarea' }, title: 'Prompt', text: 'Type the prompt. Add {{clipboard}} to drop in whatever you copied last.' },
      { at: { css: '#prompt-category', up: 2 }, title: 'Category and context', text: 'A category such as Writing/Email groups the prompt in the list. The context is where it is saved.' },
      { at: { text: 'Create Prompt' }, title: 'Create Prompt', text: 'Saves the prompt. It is still there after a restart.' },
    ],
  },
  {
    name: 'live-preview',
    title: 'Live Preview',
    subtitle: 'See a prompt filled in, as it will be inserted.',
    setup: async app => {
      await openPrompt(app, 'Summary for a busy reader')
      await app.clickButton('Live Preview')
      await app.fill('input[placeholder="Value for audience..."]', 'the leadership team')
      await app.waitFor('the filled preview', `return document.querySelector('[data-testid="editor-column"] pre:not([data-testid="hidden-marked"])')?.textContent.includes('the leadership team')`)
    },
    notes: [
      { at: { text: 'Template', up: 1 }, title: 'Template and Live Preview', text: 'Switch between writing the prompt and seeing it filled in.' },
      { at: { css: 'input[placeholder="Value for audience..."]' }, title: 'Try your variables', text: 'Type a test value for each blank to see the prompt with it.' },
      { at: { css: '#test-selection', up: 2 }, title: 'Test values', text: 'A value typed here replaces your real selection or clipboard, in the preview only.' },
      { at: { text: 'Copy Preview' }, title: 'Copy Preview', text: 'Copies the filled-in prompt.' },
      { at: { css: '[data-testid="editor-column"] pre:not([data-testid="hidden-marked"])' }, title: 'What will be pasted', text: 'Made by the same engine that inserts the prompt, so it is the text that will be inserted.' },
      { at: { css: '[data-testid="editor-column"] .token-badge' }, title: 'Special tokens', text: 'The codes found in the prompt. {{clipboard}} is replaced by what is on your clipboard.' },
    ],
  },
  {
    name: 'inbox',
    title: 'Inbox',
    subtitle: 'Text you copy in any app is kept here.',
    setup: async app => {
      await app.go('Inbox')
      await app.seeText('Save as prompt')
      await app.run(`document.querySelector('main details').open = true; return true`)
    },
    notes: [
      { at: { text: 'Pause capture', up: 1 }, title: 'Pause capture', text: 'While capture is paused, nothing you copy is saved. Resume capture starts it again.' },
      { at: { css: '[role="tablist"]' }, title: 'Inbox and Trash', text: 'Delete moves an item to Trash. Open Trash and click Restore to bring it back.' },
      { at: { text: 'Filter Inbox' }, title: 'Filter', text: 'Type to narrow the list by text or app.' },
      { at: { text: 'Save as prompt', closest: 'li' }, title: 'Captured text', text: 'Text you copy in any app appears here, with the app it came from and when.' },
      { at: { text: 'Save as prompt', up: 1 }, title: 'Save as prompt or Delete', text: 'Save as prompt turns the item into a prompt. Delete moves it to Trash.' },
      { at: { css: 'main details summary' }, title: 'Privacy filters', text: 'Nothing is saved while an ignored app is in front, and text that looks like a secret is never saved.' },
    ],
  },
  {
    name: 'clip-queue',
    title: 'Clip queue',
    subtitle: 'Copy several things, then paste them back one at a time.',
    setup: async app => { await app.go('Clip queue'); await addToQueue(app, ['npm test', 'npm run build', 'git tag v1.0.0']) },
    notes: [
      { at: { css: 'textarea[placeholder^="Type or paste"]' }, title: 'Add a clip', text: 'Type or paste text and click Add to queue.' },
      { at: { text: 'Add clipboard' }, title: 'Add clipboard', text: 'Adds what is on the clipboard. Text that looks like a secret is never added.' },
      { at: { text: 'Copy next clip' }, title: 'Copy next clip', text: 'Puts the next clip on the clipboard, ready to paste.' },
      { at: { text: 'Oldest first', up: 1 }, title: 'Oldest or newest first', text: 'Choose which end of the queue is copied next.' },
      { at: { text: 'Active Queue (3)', up: 1 }, title: 'Queue, Pinned, Recycle Bin, Scratchpad', text: 'Pinned clips and the Scratchpad are kept after a restart. Removed clips can be restored.' },
      { at: { text: 'Strip HTML', up: 1 }, title: 'Clean-up buttons', text: 'Tidy a clip in place, such as removing extra spaces or HTML tags or changing capitals.' },
      { at: { text: 'Queue codes for prompts', up: 1 }, title: 'Queue codes', text: 'Put [POPCLIP] in a prompt and it pastes the next clip from the queue.' },
    ],
  },
  {
    name: 'palette',
    title: 'Command palette',
    subtitle: 'Press Ctrl+K (Cmd+K on macOS) in the main window, type a command and press Enter.',
    keepFocus: true,
    setup: async app => {
      await app.go('Clip queue')
      await app.press('body', 'k', { ctrlKey: true })
      await app.find(PALETTE)
    },
    teardown: async app => {
      await app.press(PALETTE, 'Escape')
      await app.waitFor('the palette to close', `return !document.querySelector('[aria-label="Command palette"]')`)
    },
    notes: [
      { at: { text: 'Search commands, prompts and clips' }, title: 'Search', text: 'Type a command, a prompt or a clip, then press Enter to run it.' },
      { at: { text: 'ESC' }, title: 'Close', text: 'Escape closes the palette.' },
      { at: { text: 'Clip 1 in the queue • Press 1 to copy', closest: '.cursor-pointer' }, title: 'Queued clips', text: 'Clips in the clip queue come first. Press 1 to 9 to copy one.' },
      { at: { text: 'Pinned • Click to edit', closest: '.cursor-pointer' }, title: 'Prompts', text: 'Choose a prompt to open it in the editor.' },
      { at: { css: '[aria-label="Command palette"] .border-t' }, title: 'Keys', text: 'The arrow keys move, Enter runs the selected entry, and 1 to 9 copy a clip.' },
    ],
  },
  {
    name: 'settings',
    title: 'Settings',
    subtitle: 'Back up your data, keep prompts as files, and find the capture settings.',
    setup: async app => {
      await terminalRule(app)
      await app.go('Settings')
      await app.find('[aria-label="Remove rule for Terminal"]')
      await app.seeText('Show data folder')
    },
    notes: [
      { at: { text: 'Back up now', up: 1 }, title: 'Your data', text: 'Back up now copies the whole database. Export and Import move your prompts to a file and back.' },
      { at: { css: 'main details summary' }, title: 'Backups', text: 'Lists the backups. PromptPro makes one a day and keeps the newest 14, besides the newest 14 you make.' },
      { at: { text: 'Choose folder…' }, title: 'Prompts as files', text: 'Keeps every prompt as a Markdown file in a folder you pick. Deleting a file deletes its prompt.' },
      { at: { text: 'Open Inbox privacy filters →' }, title: 'Clipboard capture', text: 'Pausing capture and the apps that are never captured are on the Inbox page.' },
    ],
  },
  {
    // The page is taller than the window, and a window can only grow so far in the container: the shot scrolls
    // to the part it shows instead.
    name: 'settings-rules',
    title: 'Switch by app',
    subtitle: 'Rules that choose the prompts and the way text goes in for the app in front.',
    keepScroll: true,
    setup: async app => {
      await app.go('Settings')
      // Leave room above the section for the bar at the top, in case it stays in view.
      await app.run(`const s = [...document.querySelectorAll('main section')].find(s => s.innerText.trim().startsWith('Switch by app'))
        window.scrollTo(0, s.getBoundingClientRect().top + scrollY - 90); return true`)
    },
    notes: [
      { at: { text: 'Remove rule for Terminal', up: 1 }, title: 'A rule by app', text: 'While Terminal is in front, the Deck lists Work prompts first and text is typed out.' },
      { at: { text: 'App name', closest: 'form' }, title: 'Add a rule', text: 'Enter an app name, choose a context and an insert method, and click Add rule.' },
    ],
  },
  {
    name: 'settings-more',
    title: 'More settings',
    subtitle: 'Choose where hidden characters are stripped, and turn sounds and tooltips on or off.',
    keepScroll: true,
    setup: async app => {
      await app.go('Settings')
      await app.run('window.scrollTo(0, document.documentElement.scrollHeight); return true')
    },
    notes: [
      { at: { text: 'Always strip: Command Deck', closest: 'section' }, title: 'Hidden characters', text: 'Tick a source and hidden characters are stripped there without asking. Otherwise PromptPro asks.' },
      { at: { css: '#setting-sounds', closest: 'section' }, title: 'Sounds', text: 'Plays a short sound when you copy, save or delete.' },
      { at: { css: '#setting-tooltips', closest: 'section' }, title: 'Tooltips', text: 'Turn off tooltips on hover. Tooltips on keyboard focus and the ? help buttons stay on.' },
      { at: { css: 'main dl', closest: 'section' }, title: 'Shortcuts', text: 'Ctrl+Shift+Space opens the Command Deck in any app, Cmd on macOS. Prompt hotkeys are set in the editor.' },
    ],
  },
  {
    name: 'text-inspector',
    title: 'Text inspector',
    subtitle: 'Count, transform and check text for secrets.',
    setup: async app => {
      await app.go('Text inspector')
      await app.fill('textarea[placeholder^="Paste or type"]', 'deploy notes\nregion=eu-west-1\nregion=eu-west-1\nexport AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE')
      await app.seeText('This text looks like it contains a secret')
      await wholePage(app)
    },
    teardown: windowBack,
    notes: [
      { at: { css: 'main h1 + span' }, title: 'Kind of text', text: 'Says what kind of text this is. Here it holds a credential.' },
      { at: { text: 'Copy Result', up: 2 }, title: 'Paste, copy or queue', text: 'Paste Clipboard puts the clipboard here. Copy Result copies the text. Add to queue adds it to the clip queue.' },
      { at: { css: 'main .grid.mb-6' }, title: 'Counts', text: 'Characters, non-space characters, words, lines and estimated LLM tokens.' },
      { at: { text: 'This text looks like it contains a secret', up: 2 }, title: 'Secret warning', text: 'If the text looks like a secret, such as an AWS access key, a warning names the kind of secret.' },
      { at: { text: 'Text to inspect' }, title: 'Text', text: 'Paste or type the text to inspect.' },
      { at: { text: 'Dedup Lines', closest: '.space-y-2' }, title: 'Transforms', text: 'Dedup Lines, Sort Lines, Prettify JSON, URL Encode and the rest change the text in place.' },
    ],
  },
  {
    name: 'libraries',
    title: 'Libraries',
    subtitle: 'Group your prompts into libraries, kept on this computer.',
    setup: async app => {
      await app.go('Libraries')
      await app.clickButton('Code review kit')
      await app.waitFor('the library prompts', `return document.querySelectorAll('[aria-label="Prompts in this library"] li').length === 3`)
      await wholePage(app)
    },
    teardown: windowBack,
    notes: [
      { at: { css: '#libraryName', closest: 'form' }, title: 'Create a library', text: 'Name a library, add a description if you like, and click Create Library.' },
      { at: { text: 'Code review kit', closest: '.space-y-2' }, title: 'Your libraries', text: 'Select a library to see and change its prompts.' },
      { at: { text: 'Add a prompt to this library' }, title: 'Add a prompt', text: 'Choose a saved prompt to put it in this library.' },
      { at: { text: 'Prompts in this library' }, title: 'Prompts in the library', text: 'The prompts in the selected library.' },
      { at: { text: 'Remove' }, title: 'Remove', text: 'Each prompt has a Remove button, which takes it out of this library.' },
    ],
  },
  {
    name: 'ab-testing',
    title: 'A/B testing',
    subtitle: 'Compare prompt variants and log how each one does.',
    setup: async app => {
      await abResults(app)
      await app.go('A/B testing')
      await app.clickButton('Shorter review prompt')
      await app.seeText('Results Summary')
      await wholePage(app)
    },
    teardown: windowBack,
    notes: [
      { at: { css: '#experimentName', closest: 'form' }, title: 'Create an experiment', text: 'Enter an experiment name and click Create Experiment.' },
      { at: { text: 'Shorter review prompt', closest: 'button' }, title: 'Experiments', text: 'Select an experiment to add its variants and log results.' },
      { at: { css: '#variant', closest: 'form' }, title: 'Log Result', text: 'Choose a variant, describe the result and click Log Result.' },
      { at: { text: 'Results Summary', up: 1 }, title: 'Results Summary', text: 'Counts each result per variant. Experiments, variants and results are kept after a restart.' },
      { at: { css: '#variantText', closest: '.shadow' }, title: 'Experiment Variants', text: 'Type each variant and click Add Variant. The variants are listed under the form.' },
    ],
  },
  {
    name: 'privacy',
    title: 'Privacy',
    subtitle: 'Says what PromptPro stores, and checks pasted text for secrets.',
    setup: async app => { await app.go('Privacy') },
    notes: [
      { at: { text: 'No telemetry', up: 1 }, title: 'No telemetry', text: 'No analytics and no tracking, and the app makes no network requests. Prompts leave this computer only if you send them to a model elsewhere from the command line.' },
      { at: { text: 'Stored on this computer', up: 1 }, title: 'Stored on this computer', text: 'A SQLite database in your data folder. PromptPro does not encrypt it, so encrypt your disk.' },
      { at: { text: 'Chrome extension link', up: 1 }, title: 'Chrome extension link', text: 'The extension reaches this library through a helper program on this computer, with no network.' },
      { at: { css: '#secret-test-text' }, title: 'Secret check', text: 'Paste text to see what PromptPro flags as a possible secret, such as an API key or token.' },
      { at: { text: 'Result', up: 1 }, title: 'Result', text: 'Names the kind of secret and the part that matched. The editor and Text inspector warn the same way.' },
    ],
  },
]

// Each Deck shot opens the Deck again, which reloads its list and clears any search or form; wait for that
// before setting up, or the reload can wipe what the setup typed.
export const DECK_SHOTS = [
  {
    name: 'deck',
    title: 'Command Deck',
    subtitle: 'Press Ctrl+Shift+Space (Cmd+Shift+Space on macOS) in any app to insert a prompt there.',
    keepFocus: true,
    setup: async app => {
      await sleep(1000)
      await app.waitFor('the Deck list and preview', `return document.querySelectorAll('[role="option"]').length > 0 && document.querySelector('pre[aria-label="Preview"]')?.textContent.trim().length > 0`)
    },
    notes: [
      { at: { css: '[data-testid="deck-drag-handle"]' }, title: 'Move the Deck', text: 'Drag this strip to move the Deck. It opens there again next time.' },
      { at: { text: 'Search prompts' }, title: 'Search', text: 'Type to find a prompt. Matching Inbox clips are listed after the prompts.' },
      { at: { css: '[role="listbox"]' }, title: 'Prompts and clips', text: 'Move with the arrow keys. Ctrl+1 to Ctrl+9 (Cmd on macOS) insert one of the first nine.' },
      { at: { css: 'pre[aria-label="Preview"]' }, title: 'Preview', text: 'The text of the selected entry.' },
      { at: { css: 'footer' }, title: 'Keys', text: 'Enter pastes, Shift+Enter types it out, Alt+Enter only copies, and Esc puts the Deck away.' },
    ],
  },
  {
    name: 'deck-fill',
    title: 'Fill in the blanks',
    subtitle: 'A prompt with blanks asks for each one before anything is inserted.',
    keepFocus: true,
    setup: async app => {
      await sleep(1000)
      await app.fill(DECK_SEARCH, 'Polite follow-up')
      await app.waitFor('only the prompt searched for', `return document.querySelectorAll('[role="option"]').length === 1`)
      await app.press(DECK_SEARCH, 'Enter')
      await app.fill('input[name="name"]', 'Sam')
      await app.fill('input[name="topic"]', 'the contract draft')
      await app.waitFor('the filled text', `return document.querySelector('[aria-label="Text it will insert"]')?.textContent.includes('Sam about the contract draft')`)
    },
    notes: [
      { at: { text: 'Search prompts' }, title: 'The prompt', text: 'Find a prompt and press Enter to use it.' },
      { at: { text: 'Fill in the blanks' }, title: 'Fill in the blanks', text: 'This prompt has the blanks {{name}} and {{topic}}, so the Deck asks for them first.' },
      { at: { css: 'input[name="name"]', closest: 'label' }, title: 'One field per blank', text: 'A blank with no default must be filled. A blank with a default starts filled in.' },
      { at: { css: 'pre[aria-label="Text it will insert"]' }, title: 'It will insert', text: 'The text that will go in. Press Enter to use it, or Escape to go back.' },
    ],
  },
]
