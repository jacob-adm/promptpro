// What each Chrome extension screenshot shows and what its markers point at, for
// tests/e2e-app/screenshots.extension.shots.mjs. `at` finds the control as FIND in screenshots.render.mjs
// does, in the side panel or the page the shot is of; `in: 'picker'` looks in the picker's frame instead,
// and `toast: true` finds the toast the extension shows on the page. Worded after docs/manual/browser-extension.md.
//
// `on` says what is captured: the side panel page, or the demo web page with whatever the extension shows
// over it. Each setup runs once and starts from where the one before left off; both themes are captured
// from the same state.

const FOLLOW_UP = 'Polite follow-up'
const card = text => `[...document.querySelectorAll('.prompt-card')].find(c => c.textContent.includes(${JSON.stringify(text)}))`
const shown = css => `getComputedStyle(document.querySelector(${JSON.stringify(css)})).display !== 'none'`

// A prompt copied from a web page with characters no one can see in it: a zero-width space and a tag character.
const HIDDEN = `Launch note\n\nWrite a two-line launch note for the new search filters.${String.fromCodePoint(0x200B)} Keep it friendly.${String.fromCodePoint(0xE0041)}`

/** The Prompts view with every prompt listed. */
async function allPrompts(ctx) {
  const { ui } = ctx
  await ui.click('#mode-tab-prompts')
  await ui.click('#category-bar [data-category="All"]')
  await ui.until(`!!${card(FOLLOW_UP)} && document.querySelectorAll('.prompt-card').length >= 6`, 'the demo library in the side panel')
}

export const EXT_SHOTS = [
  // The page's shots come first and the side panel's after, with one switch between them. The side panel is still
  // used from behind the page, as a person uses it beside one. (This order, the blocked site set through the
  // extension and the variables form closed rather than inserted were chosen while Chromium stopped answering
  // for the page at random; the cause turned out to be Docker's small /dev/shm, now avoided in browserOn.)
  {
    name: 'page-picker',
    on: 'page',
    title: 'In-page picker',
    subtitle: 'Press Alt+Shift+K, or Cmd+Shift+K on macOS, in a text box to open the picker.',
    setup: async ctx => {
      await ctx.openPage('')
      await ctx.focusBox()
      await ctx.openPicker()
      await ctx.pickerType('code')
      await ctx.pickerUntil(`document.querySelectorAll('.promptpro-item').length >= 2`, 'the search results')
      await ctx.pickerKey('ArrowDown')
      await ctx.pickerUntil(`document.querySelectorAll('.promptpro-item')[1]?.classList.contains('selected')`, 'the second result highlighted')
    },
    notes: [
      { at: { in: 'picker', css: '.promptpro-search-input' }, title: 'Search', text: 'Type to narrow the list.' },
      { at: { in: 'picker', css: '.promptpro-categories' }, title: 'Categories', text: 'Click one to list only its prompts.' },
      { at: { in: 'picker', css: '.promptpro-item.selected' }, title: 'Highlighted prompt', text: 'Up and Down move the highlight. Enter inserts it.' },
      { at: { in: 'picker', css: '.promptpro-footer' }, title: 'Keys', text: 'Up and Down to move, Enter to insert, Esc to close.' },
    ],
  },
  {
    name: 'page-picker-fill',
    on: 'page',
    title: 'Fill in variables in the picker',
    subtitle: "The picker asks for a prompt's variables before it inserts it.",
    setup: async ctx => {
      if (!ctx.picker) {
        await ctx.openPage('')
        await ctx.focusBox()
        await ctx.openPicker()
      }
      await ctx.pickerType('follow-up')
      await ctx.pickerUntil(`document.querySelectorAll('.promptpro-item').length === 1`, 'one result')
      await ctx.pickerKey('Enter')
      await ctx.pickerUntil(`document.querySelectorAll('.promptpro-var-field input').length === 2`, 'the variables form')
      await ctx.pickerFill(0, 'Sam')
      await ctx.pickerFill(1, 'the release date')
    },
    teardown: async ctx => {
      await ctx.pickerClick('#promptpro-btn-inject-vars')
      await ctx.boxHas('Sam')
      await ctx.closePicker()
    },
    notes: [
      { at: { in: 'picker', css: '.promptpro-vars-form' }, title: 'Variables', text: 'One field for each variable. Enter in a field inserts the prompt.' },
      { at: { in: 'picker', css: '.promptpro-var-pills' }, title: 'Quick fill', text: 'Fills the field with your clipboard text, the page selection or a recent clip.' },
      { at: { in: 'picker', css: '#promptpro-btn-cancel-vars' }, title: 'Back', text: 'Returns to the list without inserting.' },
      { at: { in: 'picker', css: '#promptpro-btn-inject-vars' }, title: 'Inject Prompt', text: 'Inserts the filled prompt into the text box you clicked.' },
    ],
  },
  {
    name: 'page-inserted',
    on: 'page',
    title: 'Inserted into the page',
    subtitle: 'Insert types the prompt into the text box you last clicked on the page.',
    setup: async ctx => {
      await ctx.front('page')
      await ctx.boxHas('Sam')
    },
    notes: [
      { at: { css: '#box' }, title: 'The text box', text: 'The filled prompt, typed in where you last clicked. The page receives only the text you insert.' },
    ],
  },
  {
    name: 'page-hidden-chars',
    on: 'page',
    title: 'Hidden characters',
    subtitle: 'Before it inserts text with hidden characters, the picker shows them and asks.',
    setup: async ctx => {
      const contextId = (await ctx.app.ipc('get_contexts')).ok[0].id
      ctx.hidden = (await ctx.app.ipc('create_prompt', { input: { text: HIDDEN, category: 'Writing', contextId } })).ok.id
      if (!ctx.page) await ctx.openPage('')
      await ctx.focusBox()
      await ctx.openPicker()
      await ctx.pickerType('Launch note')
      await ctx.pickerUntil(`document.querySelectorAll('.promptpro-item').length === 1`, 'one result')
      await ctx.pickerKey('Enter')
      await ctx.pickerUntil(`!!document.querySelector('[role=alertdialog]')`, 'the hidden characters question')
    },
    teardown: async ctx => {
      // Strip them on this site from now on, so the Blocked sites dialog lists it.
      await ctx.pickerClick('[role=alertdialog] input[type=checkbox]')
      await ctx.pickerClick('[role=alertdialog] button[data-choice=strip]')
      await ctx.boxHas('Keep it friendly.')
      await ctx.closePicker()
      await ctx.app.ipc('delete_prompt', { id: ctx.hidden })
    },
    notes: [
      { at: { in: 'picker', css: '[role=alertdialog] pre' }, title: 'Marked text', text: 'Each hidden character is shown as ⟦U+…⟧. You cannot see them, but a model reads them.' },
      { at: { in: 'picker', css: '[role=alertdialog] label' }, title: 'Always strip', text: 'Strips them on this site from now on, without asking.' },
      { at: { in: 'picker', css: '[role=alertdialog] [data-choice=strip]' }, title: 'Strip and insert', text: 'Inserts the text without the hidden characters.' },
      { at: { in: 'picker', css: '[role=alertdialog] [data-choice=asis]' }, title: 'Insert as is', text: 'Inserts the text with them.' },
      { at: { in: 'picker', css: '[role=alertdialog] [data-choice=cancel]' }, title: 'Cancel', text: 'Inserts nothing.' },
    ],
  },
  {
    name: 'page-save-selection',
    on: 'page',
    title: 'Save Selection',
    subtitle: 'Select text on a page, right-click it and choose Save Selection as Prompt.',
    setup: async ctx => {
      if (!ctx.page) await ctx.openPage('')
      await ctx.focusBox()
      await ctx.saveSelection(null, 'Saved selection')
    },
    teardown: async ctx => {
      const pick = await ctx.page.value(`document.querySelector('#pick').innerText.trim().slice(0, 40)`)
      for (const p of (await ctx.app.ipc('get_prompts')).ok.filter(p => p.text.trim().startsWith(pick))) await ctx.app.ipc('delete_prompt', { id: p.id })
    },
    retry: true,
    notes: [
      { at: { css: '#pick' }, title: 'Selected text', text: 'Saved into your library under the category Saved, and added to the clip stream.' },
      { at: { toast: true }, title: 'Saved', text: 'The page says so. An open side panel shows the new prompt straight away.' },
    ],
  },
  {
    name: 'page-save-refused',
    on: 'page',
    title: 'Save Selection on a blocked site',
    subtitle: 'On a blocked site Save Selection saves nothing, and the page says why.',
    setup: async ctx => {
      // The site is blocked as the Blocked sites form has the extension do it, without the side panel. The
      // Blocked sites shot shows the form itself.
      const worker = await ctx.browser.worker()
      try {
        await worker.value(`(async () => {
          const site = siteHost('https://www.mybank.example/login')
          const { custom_ignored_domains: sites = [] } = await chrome.storage.local.get(['custom_ignored_domains'])
          if (!sites.includes(site)) await chrome.storage.local.set({ custom_ignored_domains: [...sites, site] })
          return site })()`)
      } finally {
        worker.close()
      }
      await ctx.openPage('account')
      await ctx.saveSelection('https://secure.mybank.example/payroll', 'not saved')
    },
    retry: true,
    notes: [
      { at: { css: '#pick' }, title: 'Selected text', text: 'Kept out of your library and the clip stream.' },
      { at: { toast: true }, title: 'Not saved', text: 'The page names the site and says why nothing was saved.' },
    ],
  },
  {
    name: 'panel-library',
    on: 'panel',
    title: 'Side panel',
    subtitle: 'The side panel lists the prompts in your PromptPro library.',
    setup: allPrompts,
    notes: [
      { at: { css: '#search-input' }, title: 'Search', text: 'Type to narrow the list. Press / to jump here.' },
      { at: { css: '#category-bar' }, title: 'Categories', text: 'Click a category to list only its prompts, or All to list every prompt.' },
      { at: { css: '#category-bar [data-category="Favorites"]' }, title: 'Favourites', text: 'Lists only the prompts you starred.' },
      { at: { css: '.prompt-card .card-actions', nth: 1 }, title: 'Star, edit and delete', text: 'Mark the prompt as a favourite, edit it, or delete it after a question.' },
      { at: { css: '.prompt-card .prompt-card-vars' }, title: 'Variables', text: 'A prompt with variables asks for them before it is copied or inserted.' },
      { at: { css: '.prompt-card .card-buttons', nth: 1 }, title: 'Copy and Insert', text: "Insert types the prompt into the page's text box. Copy puts it on the clipboard." },
    ],
  },
  {
    name: 'panel-toolbar',
    on: 'panel',
    title: 'Side panel buttons',
    subtitle: 'The buttons along the top of the side panel.',
    setup: allPrompts,
    notes: [
      { at: { css: '#daemon-status' }, title: 'Connection', text: 'Host Active means the side panel reads and saves your desktop library.' },
      { at: { css: '#btn-blocked-sites' }, title: 'Blocked sites', text: 'Where Save Selection saves nothing, and where hidden characters are stripped without asking.' },
      { at: { css: '#btn-sound-toggle' }, title: 'Sounds', text: 'Turns the short sounds the side panel plays on and off.' },
      { at: { css: '#btn-omnibar' }, title: 'Command bar', text: 'Finds a prompt as you type and runs it with Enter.' },
      { at: { css: '#btn-sync' }, title: 'Sync', text: 'Reads your library from the desktop app again.' },
      { at: { css: '#btn-new-prompt' }, title: 'New', text: 'Adds a prompt to your library.' },
      { at: { css: '[aria-label="Deck Workspace Views"]' }, title: 'Views', text: 'Prompts Studio lists your prompts. Ambient Stream holds the clips you grabbed.' },
    ],
  },
  {
    name: 'panel-fill',
    on: 'panel',
    title: 'Fill in variables',
    subtitle: 'A prompt with variables asks for them before Insert or Copy.',
    setup: async ctx => {
      const { ui } = ctx
      await ui.clickWithin(card(FOLLOW_UP), '.btn-inject')
      await ui.until(shown('#variable-modal'), 'the variables form')
      await ctx.fillPanel(0, 'Sam')
      await ctx.fillPanel(1, 'the release date')
      await ui.until(`document.querySelector('#variable-live-preview').textContent.includes('the release date')`, 'the filled preview')
    },
    // Closed, not inserted: the inserted text is shown after the picker inserts it (page-inserted).
    teardown: async ctx => {
      await ctx.ui.click('#var-modal-cancel')
      await ctx.ui.until(`!(${shown('#variable-modal')})`, 'the variables form to close')
    },
    notes: [
      { at: { css: '#variable-inputs-container' }, title: 'Variables', text: "One field for each variable. Enter in a field does what the form's main button does." },
      { at: { css: '#variable-live-preview', up: 1 }, title: 'Live preview', text: 'The prompt with your values filled in. Its Copy button copies it.' },
      { at: { css: '#var-modal-copy' }, title: 'Copy', text: 'Puts the filled prompt on the clipboard.' },
      { at: { css: '#var-modal-inject' }, title: 'Inject Prompt', text: 'Types the filled prompt into the text box you last clicked on the page.' },
    ],
  },
  {
    name: 'panel-stream',
    on: 'panel',
    title: 'Clip stream',
    subtitle: 'The Stream view keeps only the clips you grab from the clipboard.',
    setup: async ctx => {
      const { ui } = ctx
      await ui.click('#mode-tab-stream')
      await ui.until(`document.querySelector('#btn-grab-clipboard').offsetParent !== null`, 'the stream view')
      for (const clip of ['TypeError: Cannot read properties of undefined (reading "map")', 'SELECT id, title FROM prompts ORDER BY updated_at DESC;',
        'Thanks for the quick turnaround on the review.']) await ctx.grab(clip)
      for (const text of ['Thanks for the quick', 'SELECT id']) {
        await ui.clickWithin(`[...document.querySelectorAll('.stream-card')].find(c => c.textContent.includes(${JSON.stringify(text)}))`, '.stream-checkbox')
      }
      await ui.until(`document.querySelectorAll('.stream-card.selected').length === 2`, 'two selected clips')
    },
    teardown: async ctx => {
      await ctx.ui.click('#btn-batch-cancel')
      await ctx.ui.until(`document.querySelectorAll('.stream-card.selected').length === 0`, 'the selection cleared')
    },
    notes: [
      { at: { css: '#btn-grab-clipboard' }, title: 'Grab Clip', text: 'Adds the clipboard text to the stream. Text that looks like a secret is not grabbed.' },
      { at: { css: '#btn-pop-stream' }, title: 'Pop', text: 'Inserts the newest clip into the page and removes it from the stream.' },
      { at: { css: '#btn-purge-stream' }, title: 'Purge', text: 'Empties the stream.' },
      { at: { css: '#btn-toggle-select-all' }, title: 'Select all', text: 'Selects every clip, or clears the selection.' },
      { at: { css: '#stream-batch-hud' }, title: 'Selected clips', text: 'Merge them with new lines or commas or into a JSON array, clean their whitespace, or delete them.' },
      { at: { css: '.stream-card .stream-card-footer' }, title: 'Clip buttons', text: 'Insert, copy or delete one clip.' },
    ],
  },
  {
    name: 'panel-blocked-sites',
    on: 'panel',
    title: 'Blocked sites',
    subtitle: 'Save Selection saves nothing you select on these sites or their subdomains.',
    setup: async ctx => {
      const { ui } = ctx
      await ui.click('#btn-blocked-sites')
      await ui.until(shown('#sites-modal'), 'the Blocked sites dialog')
      await ui.until(`document.querySelector('#sites-builtin').textContent.length > 0 && document.querySelectorAll('#strip-sites li').length === 1`, 'the built-in sites and the always-strip site')
      await ui.until(`[...document.querySelectorAll('#sites-mine li span')].some(s => s.textContent === 'mybank.example')`, 'mybank.example in your sites')
    },
    teardown: async ctx => {
      await ctx.ui.key('Escape')
      await ctx.ui.until(`!(${shown('#sites-modal')})`, 'the dialog to close')
    },
    notes: [
      { at: { css: '#sites-form' }, title: 'Add a site', text: 'Type a site or a full address. Text that is not a site is refused.' },
      { at: { css: '#sites-mine' }, title: 'Your sites', text: 'The sites you added. Remove takes one off the list.' },
      { at: { css: '#sites-builtin' }, title: 'Built in', text: 'Password manager, bank and sign-in sites. They are always blocked.' },
      { at: { css: '#strip-sites' }, title: 'Hidden characters', text: 'Sites where hidden characters are stripped without asking. Remove brings the question back.' },
    ],
  },
  {
    name: 'panel-command-bar',
    on: 'panel',
    title: 'Command bar',
    subtitle: 'Find a prompt or a clip as you type and run it with Enter.',
    setup: async ctx => {
      const { ui } = ctx
      await allPrompts(ctx)
      await ui.click('#btn-omnibar')
      await ui.until(shown('#omnibar-modal'), 'the command bar')
      await ui.until(`document.querySelectorAll('#omnibar-list .omnibar-item').length >= 3`, 'the command bar results')
    },
    teardown: async ctx => {
      await ctx.ui.click('#omnibar-esc-btn')
      await ctx.ui.until(`!(${shown('#omnibar-modal')})`, 'the command bar to close')
    },
    notes: [
      { at: { css: '#omnibar-input' }, title: 'Search', text: 'Type to find a prompt. Up and Down move the highlight.' },
      { at: { css: '#omnibar-list .omnibar-item.active' }, title: 'Highlighted', text: 'Enter runs it and inserts it into the page.' },
      { at: { css: '#omnibar-list .omnibar-chord-pill.chord-num' }, title: 'Clip number', text: 'With the search box empty, press 1 to 9 to insert that clip.' },
      { at: { css: '#omnibar-esc-btn' }, title: 'Close', text: 'Esc closes the command bar.' },
    ],
  },
]

// Run on a second browser profile where the desktop app's helper is not registered: what a person who
// installs only the extension sees, with the sample prompts it starts with.
export const NO_APP_SHOTS = [
  {
    name: 'panel-without-app',
    on: 'panel',
    title: 'Without the desktop app',
    subtitle: "The extension also works alone, from the browser's own storage.",
    setup: async ctx => {
      await ctx.ui.until(`document.querySelector('#daemon-status .status-label').textContent === 'Browser Local'`, 'the Browser Local status')
      await ctx.ui.until(`document.querySelectorAll('.prompt-card').length > 0`, 'the prompts kept in the browser')
    },
    notes: [
      { at: { css: '#daemon-status' }, title: 'Browser Local', text: "The app is not reached. Your prompts and clips are kept in the browser's own storage." },
      { at: { css: '.prompt-card' }, title: 'Your prompts', text: 'Add, edit, favourite, delete and insert them as usual. They are kept after a restart.' },
      { at: { css: '#btn-new-prompt' }, title: 'New', text: 'Saves a prompt in the browser. It joins your library once the app is reached.' },
    ],
  },
]
