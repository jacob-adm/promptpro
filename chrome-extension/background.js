// Chrome runs this file as a service worker and loads the rules here; Firefox runs it as a background
// script, listed after secret-rules.js in the manifest, and has no importScripts.
if (typeof importScripts === 'function') importScripts('secret-rules.js');
const NATIVE_HOST = 'com.promptpro.host';
// The largest count in a code such as [TAB=3], as in the app: a huge one asks for more memory than there is.
const MAX_REPEAT = 1000;

// Default starter prompts if running before native daemon sync. Nobody has used them yet: their cards say "never used".
const DEFAULT_PROMPTS = [
  {
    id: 'default-code-review',
    text: 'Please review the following code for security vulnerabilities, race conditions, edge cases, and performance bottlenecks:\n\n```{{language}}\n{{selection}}\n```\n\nProvide clear, actionable recommendations with rationale.',
    category: 'Coding',
    is_favorite: true,
    last_used: null,
    variables: ['language', 'selection']
  },
  {
    id: 'default-refactor',
    text: 'Refactor the following function for simplicity: no unnecessary abstractions, clear and minimal changes, and strict type safety:\n\n{{selection}}',
    category: 'Coding',
    is_favorite: true,
    last_used: null,
    variables: ['selection']
  },
  {
    id: 'default-summarize',
    text: 'Summarize the core arguments and actionable insights from the following text into 3 concise bullet points:\n\n{{selection}}',
    category: 'Writing',
    is_favorite: false,
    last_used: null,
    variables: ['selection']
  },
  {
    id: 'default-bug-report',
    text: '### Bug Report\n- **Date:** {{date}}\n- **Component:** {{component}}\n- **Expected Behavior:** {{expected}}\n- **Actual Behavior:** {{actual}}\n- **Steps to Reproduce:**\n1. {{steps}}\n- **Logs / Error Output:**\n```\n{{clipboard}}\n```',
    category: 'Engineering',
    is_favorite: true,
    last_used: null,
    variables: ['component', 'expected', 'actual', 'steps', 'date', 'clipboard']
  },
  {
    id: 'default-clip-diff',
    text: 'Compare and contrast the following two snippets or requirements:\n\n### Version A (Previous):\n```\n{{clip:1 | trim}}\n```\n\n### Version B (Current):\n```\n{{clip:0 | trim}}\n```\n\nDetail breaking changes, regression risks, and migration steps.',
    category: 'Engineering',
    is_favorite: false,
    last_used: null,
    variables: []
  },
  {
    id: 'default-batch-refactor',
    text: 'Please implement unit test cases for each of the following components:\n\n[CLIPBOARDSPLIT][SPLITLOOP]- Test Suite for: {{item | capwords}}\n[/SPLITLOOP]\nInclude edge cases, error conditions, and mocked dependencies.',
    category: 'Coding',
    is_favorite: false,
    last_used: null,
    variables: []
  },
  {
    id: 'default-explain-fast',
    text: 'Explain the following error succinctly in 2 sentences, followed by the exact fix:\n\n```\n{{selection | trim}}\n``` [AUTOSUBMIT]',
    category: 'Coding',
    is_favorite: false,
    last_used: null,
    variables: ['selection']
  }
];

// Initialize extension defaults and side panel behavior
// Firefox has a sidebar instead of Chrome's side panel: the toolbar button (and its shortcut) toggles it.
if (!chrome.sidePanel && globalThis.browser?.sidebarAction) {
  chrome.action.onClicked.addListener(() => browser.sidebarAction.toggle());
}

chrome.runtime.onInstalled.addListener(async () => {
  // Set up side panel to open on action icon click
  if (chrome.sidePanel?.setPanelBehavior) {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  }

  // Populate local cache defaults if empty
  const stored = await chrome.storage.local.get(['prompts', 'categories']);
  if (!stored.prompts || stored.prompts.length === 0) {
    await chrome.storage.local.set({
      prompts: DEFAULT_PROMPTS,
      categories: ['Coding', 'Writing', 'Engineering', 'General']
    });
  }

  // Create context menus
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'promptpro_save_selection',
      title: 'PromptPro: Save Selection as Prompt',
      contexts: ['selection']
    });

    chrome.contextMenus.create({
      id: 'promptpro_open_picker',
      title: 'PromptPro: Insert Prompt...',
      contexts: ['editable']
    });
  });

  // Test native connection
  sendNative({ type: 'ping' }).then(resp => {
    chrome.storage.local.set({ nativeConnected: !!resp && resp.status === 'ok' });
  }).catch(() => {
    chrome.storage.local.set({ nativeConnected: false });
  });
});

// Helper to send message to native host
async function sendNative(msg) {
  return new Promise((resolve, reject) => {
    try {
      chrome.runtime.sendNativeMessage(NATIVE_HOST, msg, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve(response);
        }
      });
    } catch (err) {
      reject(err);
    }
  });
}

// One library change or listing at a time, so a waiting change is never sent twice.
let lastTurn = Promise.resolve();
function inTurn(work) {
  const turn = lastTurn.then(work);
  lastTurn = turn.catch(() => {});
  return turn;
}

// Sends one change to the library. A favourite is a wanted value, but the helper can only flip it, so it is sent only
// where the library differs: it may be there already, as after importing this browser's export.
async function sendChange(change) {
  if (change.type === 'toggle_favorite') {
    let wanted = change.is_favorite;
    if (wanted === undefined) { // kept by 1.1.19 or older: the browser's copy shows what was wanted
      const { prompts = [] } = await chrome.storage.local.get(['prompts']);
      wanted = prompts.find(p => p.id === change.id)?.is_favorite;
    }
    const there = (await sendNative({ type: 'get_prompt', id: change.id }))?.data;
    if (there && wanted !== undefined && !!there.is_favorite === !!wanted) return { status: 'ok' };
  }
  return sendNative(change);
}

// Sends the changes made while the library could not be reached, oldest first. Returns whether none are left.
// A refused save is kept, so its text is not lost; a refused favourite or delete is dropped.
async function sendWaitingChanges() {
  const { waitingChanges = [] } = await chrome.storage.local.get(['waitingChanges']);
  while (waitingChanges.length > 0) {
    try {
      const resp = await sendChange(waitingChanges[0]);
      if (resp?.status !== 'ok' && waitingChanges[0].type === 'save_prompt') return false;
    } catch {
      return false;
    }
    waitingChanges.shift();
    await chrome.storage.local.set({ waitingChanges });
  }
  return true;
}

// Keeps a change for later. Only what the library needs is kept: the last save or favourite of a prompt, not every one.
async function keepChange(change) {
  let { waitingChanges = [] } = await chrome.storage.local.get(['waitingChanges']);
  const same = waitingChanges.findIndex(c => c.id === change.id && c.type === change.type);
  if (change.type === 'delete_prompt') {
    waitingChanges = [...waitingChanges.filter(c => c.id !== change.id), change];
  } else if (same === -1) {
    waitingChanges.push(change);
  } else {
    waitingChanges[same] = change;
  }
  await chrome.storage.local.set({ waitingChanges });
}

// Makes one change in the library, or keeps it until the library can be reached. Call it through inTurn.
async function changeLibrary(change) {
  if (await sendWaitingChanges()) {
    try {
      const resp = await sendChange(change);
      if (resp?.status === 'ok') return { success: true, isNative: true, data: resp.data };
      if (change.type !== 'save_prompt') return { success: false, error: 'The PromptPro library refused the change' };
    } catch {
      // Not reached: kept below.
    }
  }
  await keepChange(change);
  return { success: true, isNative: false };
}

// The theme is one setting in the library, shared with the app; `theme` is this browser's copy. A choice made while the
// library is away waits here and is sent when it is back; otherwise the library's theme is the one to show.
// `request` is what the page asked for: get_theme, or set_theme with a choice. Call it through inTurn.
async function syncTheme(request) {
  let { theme = 'system', themeWaiting = false } = await chrome.storage.local.get(['theme', 'themeWaiting']);
  if (request.type === 'set_theme') {
    theme = request.theme;
    themeWaiting = true;
  }
  try {
    const resp = await sendNative(themeWaiting ? { type: 'set_theme', theme } : { type: 'get_theme' });
    if (resp?.status === 'ok') {
      themeWaiting = false;
      theme = resp.data.theme || theme;
    }
  } catch {
    // Not reached: this browser keeps its own choice. An older app answers with an error, with the same result.
  }
  await chrome.storage.local.set({ theme, themeWaiting });
  return theme;
}

// Saves a new prompt, or edits the one with this id, and sets its favourite when the caller gives one.
async function savePrompt(change, { is_favorite, variables } = {}) {
  const { id, text, category } = change;
  const { isNative, data } = await changeLibrary(change);
  let prompt = data;
  const { prompts = [] } = isNative ? {} : await chrome.storage.local.get(['prompts']);
  const existing = prompts.findIndex(p => p.id === id);
  if (!isNative) {
    const before = prompts[existing] || { id, category: 'General', is_favorite: false, variables: variables || [] };
    // Saving is not using: the prompt keeps the time it was last used, and a new one has none.
    const now = new Date().toISOString();
    prompt = { ...before, text, category: category || before.category, last_used: before.last_used ?? null, created_at: before.created_at ?? now, updated_at: now };
  }
  if (is_favorite !== undefined && !!is_favorite !== !!prompt.is_favorite) {
    const { success } = await changeLibrary({ type: 'toggle_favorite', id, is_favorite: !!is_favorite });
    if (success) prompt = { ...prompt, is_favorite: !!is_favorite };
  }
  if (!isNative) {
    if (existing === -1) prompts.unshift(prompt);
    else prompts[existing] = prompt;
    await chrome.storage.local.set({ prompts });
  }
  return { success: true, isNative, prompt };
}

// Favourites or deletes a prompt in the library and makes the same change in the browser's copy.
async function changePrompt(change, update) {
  const { success, isNative, error } = await changeLibrary(change);
  if (!success) return { success, error }; // the library did not change, so this browser's copy stays too
  const { prompts = [] } = await chrome.storage.local.get(['prompts']);
  await chrome.storage.local.set({ prompts: update(prompts) });
  return { success, isNative };
}

// Helper to ensure content script is injected on active tab
async function ensureContentScript(tabId) {
  if (!tabId) return false;
  try {
    const resp = await chrome.tabs.sendMessage(tabId, { action: 'PING' });
    if (resp?.pong) return true;
  } catch {
    // Content script not yet active on tab
  }

  if (chrome.scripting?.executeScript) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ['content.js']
      });
      return true;
    } catch (err) {
      console.warn('Could not inject content script:', err);
    }
  }
  return false;
}

// Helper to unescape filter arguments
function unescapeJs(s) {
  return (s || '')
    .replaceAll('\\n', '\n')
    .replaceAll('\\t', '\t')
    .replaceAll('\\r', '\r')
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replaceAll('\\\\', '\\');
}

// Unescape HTML entities
function unescapeHtmlJs(text) {
  return (text || '')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')
    .replace(/&#(\d+);/g, (_, dec) => {
      const n = parseInt(dec, 10);
      return !isNaN(n) ? String.fromCharCode(n) : _;
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const n = parseInt(hex, 16);
      return !isNaN(n) ? String.fromCharCode(n) : _;
    });
}

// Clean duplicate spaces and excess newlines
function cleanSpacesJs(text) {
  const lines = (text || '').split('\n').map(line => line.replace(/[ \t]+/g, ' ').trim());
  let collapsed = lines.join('\n');
  collapsed = collapsed.replace(/\n{3,}/g, '\n\n').trim();
  return collapsed;
}

// Strip HTML tags and entities to clean text
function stripHtmlJs(text) {
  let s = (text || '').replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n');
  s = s.replace(/<[^>]+>/g, '');
  s = unescapeHtmlJs(s);
  return cleanSpacesJs(s);
}

// Convert HTML tables into Markdown format
function htmlTableToMarkdownJs(html) {
  if (!/<table[^>]*>[\s\S]*?<\/table>/i.test(html)) {
    return html;
  }
  return html.replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, (_, tableContent) => {
    const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    const rows = [];
    let rowMatch;
    while ((rowMatch = rowRegex.exec(tableContent)) !== null) {
      const cellRegex = /<(?:th|td)[^>]*>([\s\S]*?)<\/(?:th|td)>/gi;
      const cells = [];
      let cellMatch;
      while ((cellMatch = cellRegex.exec(rowMatch[1])) !== null) {
        const cleaned = unescapeHtmlJs(cellMatch[1].replace(/<[^>]+>/g, ''))
          .replaceAll('|', '\\|')
          .replace(/\r?\n/g, ' ')
          .trim();
        cells.push(cleaned);
      }
      if (cells.length > 0) rows.push(cells);
    }
    if (rows.length === 0) return '';
    const maxCols = Math.max(...rows.map(r => r.length));
    if (maxCols === 0) return '';
    const normalized = rows.map(r => {
      const copy = [...r];
      while (copy.length < maxCols) copy.push('');
      return copy;
    });
    const header = normalized[0];
    const separator = Array(maxCols).fill('---');
    const body = normalized.slice(1);
    const formatRow = (cols) => `| ${cols.join(' | ')} |`;
    return [formatRow(header), formatRow(separator), ...body.map(formatRow)].join('\n');
  });
}

// Inverse case transform
function inverseCaseJs(text) {
  return Array.from(text || '').map(c => {
    if (c === c.toUpperCase() && c !== c.toLowerCase()) {
      return c.toLowerCase();
    } else if (c === c.toLowerCase() && c !== c.toUpperCase()) {
      return c.toUpperCase();
    }
    return c;
  }).join('');
}

// Format date helper for ArsClip and filter compatibility
function formatDateJs(date, spec) {
  const pad = (n) => String(n).padStart(2, '0');
  const YYYY = date.getFullYear();
  const MM = pad(date.getMonth() + 1);
  const DD = pad(date.getDate());
  const HH = pad(date.getHours());
  const mm = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return spec
    .replaceAll('YYYY', YYYY)
    .replaceAll('yyyy', YYYY)
    .replaceAll('MM', MM)
    .replaceAll('DD', DD)
    .replaceAll('dd', DD)
    .replaceAll('HH', HH)
    .replaceAll('mm', mm)
    .replaceAll('ss', ss);
}

// String transformation filters (ArsClip / Unix style)
function applyFilterJs(text, filter) {
  if (!filter) return text;
  const parts = filter.split(':');
  const name = parts[0].trim().toLowerCase();
  const arg = parts.slice(1).join(':').trim();

  switch (name) {
    case 'trim': return text.trim();
    case 'upper':
    case 'uppercase': return text.toUpperCase();
    case 'lower':
    case 'lowercase': return text.toLowerCase();
    case 'title':
    case 'capitalize':
    case 'capwords':
      return text.replace(/\b\w/g, c => c.toUpperCase());
    case 'reverse':
      return Array.from(text).reverse().join('');
    case 'inverse':
    case 'swapcase':
    case 'swap_case':
      return inverseCaseJs(text);
    case 'strip_html':
    case 'striphtml':
    case 'html2text':
      return stripHtmlJs(text);
    case 'unescape':
    case 'unescape_html':
      return unescapeHtmlJs(text);
    case 'clean_spaces':
    case 'squeeze_spaces':
      return cleanSpacesJs(text);
    case 'dedup_lines':
    case 'unique':
    case 'dedup': {
      const seen = new Set();
      const out = [];
      for (const line of text.split('\n')) {
        if (!seen.has(line)) {
          seen.add(line);
          out.push(line);
        }
      }
      return out.join('\n');
    }
    case 'sort': {
      const isDesc = arg.toLowerCase() === 'desc';
      const lines = text.split('\n');
      lines.sort();
      if (isDesc) lines.reverse();
      return lines.join('\n');
    }
    case 'sort_desc': {
      const lines = text.split('\n');
      lines.sort().reverse();
      return lines.join('\n');
    }
    case 'line_count':
      return String(text.split('\n').length);
    case 'word_count':
      return String(text.trim() ? text.trim().split(/\s+/).length : 0);
    case 'char_count':
      return String(Array.from(text).length);
    case 'truncate': {
      const limit = parseInt(arg, 10);
      return !isNaN(limit) && text.length > limit ? text.substring(0, limit) + '…' : text;
    }
    case 'replace': {
      const rParts = arg.split(':');
      if (rParts.length >= 2) {
        return text.replaceAll(unescapeJs(rParts[0]), unescapeJs(rParts[1]));
      }
      return text;
    }
    case 'regex': {
      const rParts = arg.split(':');
      if (rParts.length >= 2) {
        try {
          const re = new RegExp(rParts[0], 'g');
          return text.replace(re, unescapeJs(rParts[1]));
        } catch {
          return text;
        }
      }
      return text;
    }
    case 'format':
    case 'date_format':
      return formatDateJs(new Date(), arg);
    case 'codeblock':
      return `\`\`\`${arg}\n${text}\n\`\`\``;
    case 'json':
    case 'json_escape':
      return JSON.stringify(text);
    case 'single_line':
      return text.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    case 'html_table_to_markdown':
    case 'table2md':
      return htmlTableToMarkdownJs(text);
    case 'extract_urls':
    case 'urls':
      return (text.match(/https?:\/\/[^\s"'<>\)]+/gi) || [])
        .map(u => u.replace(/[.,;:]$/, ''))
        .filter((v, i, a) => a.indexOf(v) === i)
        .join('\n');
    case 'extract_emails':
    case 'emails':
      return (text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi) || [])
        .map(e => e.toLowerCase())
        .filter((v, i, a) => a.indexOf(v) === i)
        .join('\n');
    case 'split': {
      const sParts = arg.split(':');
      const sep = sParts[0] || ',';
      const pieceIdx = parseInt(sParts[1] || '0', 10);
      const pieces = text.split(sep);
      return pieces[pieceIdx] || '';
    }
    default:
      return text;
  }
}

// The secret check the app uses: the shared rules in secret-rules.js (src/shared/secretRules.json), matched
// anywhere in the text, and a one-word value that mixes cases, digits and symbols, like a password.
const SECRET_RULES = self.PROMPTPRO_SECRET_RULES.rules.map(r => new RegExp(r.pattern, r.ignoreCase ? 'i' : ''));
const { minLength: PASSWORD_MIN, maxLength: PASSWORD_MAX } = self.PROMPTPRO_SECRET_RULES.standalonePassword;

function looksLikeStandalonePassword(t) {
  const n = [...t].length;
  if (n < PASSWORD_MIN || n > PASSWORD_MAX || /\s/.test(t) || t.includes('://')) return false;
  if (t.includes('@') && (t.split('@').pop() || '').includes('.')) return false; // an email address
  return /\p{Ll}/u.test(t) && /\p{Lu}/u.test(t) && /[0-9]/.test(t) && /[^\p{L}\p{N}]/u.test(t);
}

function isSensitiveClipboard(text) {
  if (!text || typeof text !== 'string') return false;
  const t = text.trim();
  return SECRET_RULES.some(re => re.test(t)) || looksLikeStandalonePassword(t);
}

// Security: sites where Save Selection saves nothing (password managers, banking portals, sign-in pages)
const BUILT_IN_BLOCKED_SITES = [
    '1password.com',
    'bitwarden.com',
    'vault.bitwarden.com',
    'dashlane.com',
    'lastpass.com',
    'keepersecurity.com',
    'nordpass.com',
    'roboform.com',
    'chase.com',
    'bankofamerica.com',
    'wellsfargo.com',
    'citi.com',
    'paypal.com',
    'login.gov',
    'accounts.google.com',
    'microsoftonline.com',
    'okta.com',
    'auth0.com'
  ];

// Security: Check if a domain is sensitive/ignored, by the built-in list or the person's own
function isIgnoredDomain(domain, customList = []) {
  if (!domain || typeof domain !== 'string') return false;
  const clean = domain.trim().toLowerCase().replace(/^www\./, '');
  const list = [...BUILT_IN_BLOCKED_SITES, ...(Array.isArray(customList) ? customList : [])];
  return list.some(item => clean === item || clean.endsWith('.' + item));
}

// The site a person typed, as a host name: 'https://www.mybank.example/login' -> 'mybank.example'.
// Returns '' for text that is not a site address.
function siteHost(input) {
  const text = String(input || '').trim().toLowerCase();
  if (!text || /\s/.test(text)) return '';
  let host;
  try { host = new URL(text.includes('://') ? text : `https://${text}`).hostname; } catch { return ''; }
  host = host.replace(/^www\./, '');
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : '';
}

// Helper to track recent clips and clip queue for ArsClip-style multi-clip operations
async function recordRecentClip(text, domain = '') {
  if (!text || typeof text !== 'string') return false;
  // Security Hardline: Zero storage of sensitive credentials or private keys
  if (isSensitiveClipboard(text)) return false;
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 5000) return false;
  try {
    const data = await chrome.storage.local.get(['recent_clips', 'clip_queue', 'custom_ignored_domains']);
    const customIgnored = data.custom_ignored_domains || [];
    if (domain && isIgnoredDomain(domain, customIgnored)) {
      return false;
    }
    let recent = data.recent_clips || [];
    recent = recent.filter(item => item !== trimmed);
    recent.unshift(trimmed);
    if (recent.length > 20) recent = recent.slice(0, 20);

    let queue = data.clip_queue || [];
    queue = queue.filter(item => item !== trimmed);
    queue.unshift(trimmed);
    if (queue.length > 50) queue = queue.slice(0, 50);

    await chrome.storage.local.set({ recent_clips: recent, clip_queue: queue });
    return true;
  } catch {
    return false;
  }
}

// A web page can put picker/picker.html in a frame of its own, so a picker is served only when it can show the
// token made here, where the user opened it. The first picker page to show the token owns it; any other gets nothing.
// Kept in session storage, which only the extension's own pages read: the browser may stop this script while a picker is open.
const pickerKey = (tabId) => `picker:${tabId}`;

async function openPicker(tabId) {
  await ensureContentScript(tabId);
  const token = crypto.randomUUID();
  await inPickerTurn(() => chrome.storage.session.set({ [pickerKey(tabId)]: { token } }));
  // The top frame only: that is where content.js runs.
  await chrome.tabs.sendMessage(tabId, { action: 'TOGGLE_PICKER', token }, { frameId: 0 }).catch(() => {});
}

// One check at a time, so two pages cannot both be the first. Not inTurn: that one waits for the library.
let lastPickerTurn = Promise.resolve();
function inPickerTurn(work) {
  const turn = lastPickerTurn.then(work);
  lastPickerTurn = turn.catch(() => {});
  return turn;
}

// Whether the user opened the picker this message comes from. `page` is a random id each picker page makes for itself,
// as Firefox does not say which document sent a message. The last message of a picker ends it.
function pickerMayAsk(sender, { action, token, page }) {
  return inPickerTurn(async () => {
    if (!sender.tab || !token || !page) return false;
    const key = pickerKey(sender.tab.id);
    let open = (await chrome.storage.session.get([key]))[key];
    if (open?.token !== token) return false;
    if (!open.page) {
      open = { token, page, frameId: sender.frameId };
      await chrome.storage.session.set({ [key]: open });
    }
    if (open.page !== page || open.frameId !== sender.frameId) return false;
    if (action === 'PICKER_CLOSE' || action === 'PICKER_RESULT') await chrome.storage.session.remove(key);
    return true;
  });
}

// Handle context menu clicks. A named, top-level function, so the end-to-end tests can run exactly
// what a menu item runs: a browser's own context menu cannot be opened or clicked over DevTools.
async function onContextMenuClicked(info, tab) {
  if (info.menuItemId === 'promptpro_save_selection' && info.selectionText) {
    let domain = '';
    if (tab?.url) {
      try { domain = new URL(tab.url).hostname; } catch {}
    }
    const text = info.selectionText.trim();

    // Security Hardline: Block saving secrets/keys into prompt storage
    if (isSensitiveClipboard(text)) {
      if (tab?.id) {
        await ensureContentScript(tab.id);
        chrome.tabs.sendMessage(tab.id, {
          action: 'SHOW_TOAST',
          message: '⚠️ PromptPro Security Shield: Blocked saving selection containing secret credentials!'
        }).catch(() => {});
      }
      return;
    }

    // Security Hardline: nothing selected on a password manager, bank or sign-in site, or on a site the person blocked, is saved
    const { custom_ignored_domains } = await chrome.storage.local.get(['custom_ignored_domains']);
    if (domain && isIgnoredDomain(domain, custom_ignored_domains || [])) {
      if (tab?.id) {
        await ensureContentScript(tab.id);
        chrome.tabs.sendMessage(tab.id, {
          action: 'SHOW_TOAST',
          message: isIgnoredDomain(domain)
            ? `Selection not saved: PromptPro saves nothing from ${domain}, a password manager, bank or sign-in site.`
            : `Selection not saved: ${domain} is on your list of blocked sites in PromptPro.`
        }).catch(() => {});
      }
      return;
    }

    await recordRecentClip(text, domain);
    const { isNative } = await inTurn(() => savePrompt({ type: 'save_prompt', id: crypto.randomUUID(), text, category: 'Saved' }));

    // An open side panel reloads its list: it did not make this save itself.
    chrome.runtime.sendMessage({ action: 'PROMPTS_CHANGED' }).catch(() => {});

    // Notify tab
    if (tab?.id) {
      await ensureContentScript(tab.id);
      chrome.tabs.sendMessage(tab.id, {
        action: 'SHOW_TOAST',
        message: isNative
          ? 'Saved selection to PromptPro!'
          : 'Selection saved in this browser. It joins your library once the PromptPro app is reached.'
      }).catch(() => {});
    }
  } else if (info.menuItemId === 'promptpro_open_picker' && tab?.id) {
    await openPicker(tab.id);
  }
}
chrome.contextMenus.onClicked.addListener(onContextMenuClicked);

// Handle keyboard shortcuts
chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'inject_prompt') {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) await openPicker(tab.id);
  }
});

// The picker frame only lists, resolves and reads the clipboard; library and settings changes come
// from the side panel. Page content scripts send nothing here, so nothing is answered for them.
const PICKER_ACTIONS = new Set(['LIST_PROMPTS', 'RESOLVE_TEMPLATE', 'GET_CLIPBOARD', 'PICKER_CONTEXT', 'PICKER_CLOSE', 'PICKER_RESULT']);

const isPicker = (sender) => String(sender?.url || '').startsWith(chrome.runtime.getURL('picker/picker.html'));

function senderMayAsk(sender, action) {
  const url = String(sender?.url || '');
  if (sender?.id !== chrome.runtime.id || !url.startsWith(chrome.runtime.getURL(''))) return false;
  return !isPicker(sender) || PICKER_ACTIONS.has(action);
}

// Message broker for the side panel and the picker frame
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!senderMayAsk(sender, message?.action)) {
    sendResponse({ success: false, error: 'Not allowed from this sender' });
    return false;
  }
  (async () => {
    try {
      if (isPicker(sender) && !(await pickerMayAsk(sender, message))) {
        sendResponse({ success: false, error: 'This picker was not opened by the user' });
        return;
      }
      switch (message.action) {
        case 'CHECK_STATUS': {
          let nativeConnected = false;
          try {
            const resp = await sendNative({ type: 'ping' });
            nativeConnected = !!resp && resp.status === 'ok';
          } catch {
            nativeConnected = false;
          }
          await chrome.storage.local.set({ nativeConnected });
          sendResponse({ success: true, nativeConnected });
          break;
        }

        case 'GET_THEME':
          sendResponse({ success: true, theme: await inTurn(() => syncTheme({ type: 'get_theme' })) });
          break;

        case 'SET_THEME': {
          if (!['system', 'light', 'dark'].includes(message.theme)) {
            sendResponse({ success: false, error: 'The theme is system, light or dark' });
            break;
          }
          sendResponse({ success: true, theme: await inTurn(() => syncTheme({ type: 'set_theme', theme: message.theme })) });
          break;
        }

        // The picker frame (picker/picker.html) and the page's content script talk only through here.
        // Accept these only from the picker page, and send them only to the top frame of its own tab.
        case 'PICKER_CONTEXT':
        case 'PICKER_CLOSE':
        case 'PICKER_RESULT': {
          if (!isPicker(sender)) {
            sendResponse({ success: false, error: 'Only the PromptPro picker may send this' });
            break;
          }
          const action = message.action === 'PICKER_CONTEXT' ? 'GET_PAGE_CONTEXT' : message.action;
          const resp = await chrome.tabs.sendMessage(sender.tab.id, { ...message, action }, { frameId: 0 });
          sendResponse(resp ?? { success: true });
          break;
        }

        case 'LIST_PROMPTS': {
          const library = await inTurn(async () => {
            // Until the library has every waiting change, its list would hide them.
            if (!(await sendWaitingChanges())) return null;
            try {
              const nativeResp = await sendNative({
                type: 'list_prompts',
                category: message.category,
                query: message.query
              });
              if (nativeResp?.status !== 'ok') return null;
              // Only a full list replaces the browser's copy: a search result is not the library.
              const full = !message.category && !message.query;
              await chrome.storage.local.set({ ...(full && { prompts: nativeResp.data }), nativeConnected: true });
              return nativeResp.data;
            } catch {
              return null; // Native host offline, use local storage fallback
            }
          });
          if (library) {
            sendResponse({ success: true, prompts: library, isNative: true });
            return;
          }

          const stored = await chrome.storage.local.get(['prompts']);
          let prompts = stored.prompts || DEFAULT_PROMPTS;
          if (message.category && message.category !== 'All') {
            prompts = prompts.filter(p => p.category === message.category);
          }
          if (message.query) {
            const q = message.query.toLowerCase();
            prompts = prompts.filter(p => p.text.toLowerCase().includes(q) || p.category.toLowerCase().includes(q));
          }
          sendResponse({ success: true, prompts, isNative: false });
          break;
        }

        case 'RESOLVE_TEMPLATE': {
          let clipQueue = message.clip_queue;
          if (!clipQueue || !Array.isArray(clipQueue)) {
            const stored = await chrome.storage.local.get(['clip_queue', 'recent_clips']);
            clipQueue = stored.clip_queue || stored.recent_clips || [];
          }

          let pageUrl = message.page_url || sender.tab?.url || '';
          let pageTitle = message.page_title || sender.tab?.title || '';
          let activeDomain = message.active_domain || '';

          if (!pageUrl && chrome.tabs?.query) {
            try {
              const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
              if (activeTab) {
                pageUrl = pageUrl || activeTab.url || '';
                pageTitle = pageTitle || activeTab.title || '';
                if (!activeDomain && activeTab.url) {
                  try { activeDomain = new URL(activeTab.url).hostname; } catch {}
                }
              }
            } catch {}
          }
          if (!activeDomain && pageUrl) {
            try { activeDomain = new URL(pageUrl).hostname; } catch {}
          }

          try {
            const nativeResp = await sendNative({
              type: 'resolve_template',
              text: message.text,
              variables: message.variables || {},
              selection: message.selection || '',
              clip_queue: clipQueue,
              page_url: pageUrl,
              page_title: pageTitle,
              active_domain: activeDomain
            });
            if (nativeResp && nativeResp.status === 'ok') {
              sendResponse({
                success: true,
                resolved: nativeResp.data.resolved,
                missingVariables: nativeResp.data.missing_variables,
                variableSpecs: nativeResp.data.variable_specs,
                autoSubmit: !!nativeResp.data.auto_submit,
                needsPermission: !!nativeResp.data.needs_permission,
                problem: nativeResp.data.problem || null,
                clipboardOnly: !!nativeResp.data.clipboard_only,
                disableMonitoring: !!nativeResp.data.disable_monitoring,
                mimic: !!nativeResp.data.mimic,
                mimicDelay: nativeResp.data.mimic_delay_ms || null
              });
              return;
            }
          } catch {
            // Local resolution fallback
          }

          // Text from outside the prompt (clips, the selection, the page, answers to blanks) is quoted, as in the app: the characters codes
          // are made of are swapped for code points that are never characters, so a code inside it is not one.
          const QUOTES = { '[': '\uFDD0', ']': '\uFDD1', '{': '\uFDD2', '}': '\uFDD3' };
          const quote = (outside) => String(outside).replace(/[[\]{}]/g, c => QUOTES[c]);
          // A stand-in already in the text would count as the prompt's own bracket. None is ever a real character.
          const quoteOutside = (outside) => quote(String(outside).replace(/[\uFDD0-\uFDDB]/g, ''));
          const unquote = (filled) => filled.replace(/[\uFDD0-\uFDD3]/g, c => '[]{}'[c.charCodeAt(0) - 0xFDD0]);
          // Finds `text` as written, quoted or not.
          const findQuoted = (text, flags) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, c => (QUOTES[c] ? `[\\${c}${QUOTES[c]}]` : `\\${c}`)), flags);
          // A filter sees a clip as it is; the codes the prompt itself added to it are set apart meanwhile.
          const filterQuoted = (text, filter) => {
            if (/[[\]{}]/.test(text) && unquote(text) === text && !/^[^:]*html|^\s*unescape|^\s*table2md/i.test(filter)) return applyFilterJs(text, filter);
            const setApart = (t) => t.replace(/[[\]{}]/g, c => String.fromCharCode(QUOTES[c].charCodeAt(0) + 6));
            const parts = filter.split(':');
            const name = parts[0].trim().toLowerCase();
            if (name === 'replace') for (let i = 2; i < parts.length; i++) parts[i] = setApart(parts[i]);
            return quote(applyFilterJs(unquote(setApart(text)), parts.join(':')))
              .replace(/[\uFDD6-\uFDD9]/g, c => '[]{}'[c.charCodeAt(0) - 0xFDD6]);
          };
          clipQueue = clipQueue.map(quoteOutside);
          [pageUrl, pageTitle, activeDomain] = [pageUrl, pageTitle, activeDomain].map(quoteOutside);
          const selection = quoteOutside(message.selection || '');

          let resolved = message.text || '';
          let autoSubmit = false;
          let clipboardOnly = false;
          let disableMonitoring = false;
          let mimic = false;
          let mimicDelay = null;
          let problem = null; // why this prompt must not be used, as the helper says it

          // Without the app nothing can be allowed, so a prompt never sends by itself here.
          if (resolved.includes('[AUTOSUBMIT]')) {
            resolved = resolved.replace(/\[AUTOSUBMIT\]/gi, '');
          }
          if (resolved.includes('[CLIPBOARDONLY]')) {
            clipboardOnly = true;
            resolved = resolved.replace(/\[CLIPBOARDONLY\]/gi, '');
          }
          if (resolved.includes('[DISABLEMONITORING]')) {
            disableMonitoring = true;
            resolved = resolved.replace(/\[DISABLEMONITORING\]/gi, '');
          }
          if (resolved.includes('[ENDOFMACRO]')) {
            resolved = resolved.replace(/\[ENDOFMACRO\]/gi, '');
          }
          const dataDomain = await chrome.storage.local.get(['custom_ignored_domains']);
          if (activeDomain && isIgnoredDomain(activeDomain, dataDomain.custom_ignored_domains || [])) {
            disableMonitoring = true;
          }

          // Mimic typing cadence
          const mimicMatch = /\[MIMIC(?:\s+DELAY="?(\d+)"?)?\]/i.exec(resolved);
          if (mimicMatch) {
            mimic = true;
            if (mimicMatch[1]) mimicDelay = parseInt(mimicMatch[1], 10);
            resolved = resolved.replace(/\[MIMIC(?:\s+DELAY="?\d+"?)?\]/gi, '');
          }

          // Special keystroke chords: [KEYS="Enter|Tab|Space"]
          resolved = resolved.replace(/\[KEYS="([^"]*)"\]/gi, (_, chord) => {
            return chord.split('|').map(k => {
              switch (k.trim().toLowerCase()) {
                case 'enter': case 'return': return '\n';
                case 'tab': return '\t';
                case 'space': return ' ';
                case 'back': case 'backspace': return '\x08';
                default: return k;
              }
            }).join('');
          });

          resolved = resolved.replace(/\[(TAB|ENTER|SPACE|BACK|DELETE|LEFT|RIGHT|UP|DOWN|HOME|END)=(\d+)\]/gi, (code, key, countStr) => {
            const count = parseInt(countStr, 10) || 1;
            if (count > MAX_REPEAT) {
              problem ??= `${code} repeats a key more than ${MAX_REPEAT} times`;
              return code;
            }
            const uKey = key.toUpperCase();
            const ch = uKey === 'TAB' ? '\t'
              : uKey === 'ENTER' ? '\n'
              : uKey === 'SPACE' ? ' '
              : uKey === 'BACK' ? '\b'
              : uKey === 'DELETE' ? '\x7f'
              : '';
            return ch.repeat(count);
          });
          resolved = resolved.replace(/\[SELECTLEFT(?:[:=](\d+))?\]/gi, '');
          resolved = resolved.replace(/\[SELECTRIGHT(?:[:=](\d+))?\]/gi, '');
          resolved = resolved.replace(/\[SELECTALL\]/gi, '');
          resolved = resolved.replace(/\[SELECTLEFT\]/gi, '');
          resolved = resolved.replace(/\[SELECTRIGHT\]/gi, '');
          resolved = resolved.replace(/\[HOME\]/gi, '');
          resolved = resolved.replace(/\[END\]/gi, '');
          resolved = resolved.replace(/\[INSERT\]/gi, '');
          resolved = resolved.replace(/\[LEFT\]/gi, '');
          resolved = resolved.replace(/\[RIGHT\]/gi, '');
          resolved = resolved.replace(/\[UP\]/gi, '');
          resolved = resolved.replace(/\[DOWN\]/gi, '');
          resolved = resolved.replace(/\[CUT\]/gi, '');
          resolved = resolved.replace(/\[COPY\]/gi, '');
          resolved = resolved.replace(/\[PASTE\]/gi, '');
          resolved = resolved.replace(/\[PASTEDEFAULT\]/gi, '');
          resolved = resolved.replace(/\[CANCELJAVASCRIPT\]/gi, '');

          resolved = resolved.replace(/\[ENTER\]/gi, '\n');
          resolved = resolved.replace(/\[TAB\]/gi, '\t');
          resolved = resolved.replace(/\[SPACE\]/gi, ' ');
          resolved = resolved.replace(/\[BACK\]/gi, '\x08');
          resolved = resolved.replace(/\[DEL\]/gi, '\x7f');
          resolved = resolved.replace(/\[WAIT(?:=\d+)?\]/gi, '');

          // Page and browser context tokens
          resolved = resolved
            .replace(/\[URL\]/gi, () => pageUrl)
            .replace(/{{page_url}}/gi, () => pageUrl)
            .replace(/{{url}}/gi, () => pageUrl)
            .replace(/\[PAGETITLE\]/gi, () => pageTitle)
            .replace(/{{page_title}}/gi, () => pageTitle)
            .replace(/{{title}}/gi, () => pageTitle)
            .replace(/\[DOMAIN\]/gi, () => activeDomain)
            .replace(/{{active_domain}}/gi, () => activeDomain)
            .replace(/{{domain}}/gi, () => activeDomain);

          // Random integer and GUID generation
          resolved = resolved.replace(/(?:\[RANDOM:(\d+):(\d+)\]|\{\{random:(\d+):(\d+)\}\})/gi, (_, a1, b1, a2, b2) => {
            const min = parseInt(a1 || a2, 10);
            const max = parseInt(b1 || b2, 10);
            if (isNaN(min) || isNaN(max) || min >= max) return String(min || 0);
            return String(Math.floor(Math.random() * (max - min + 1)) + min);
          });
          resolved = resolved
            .replace(/\[GUID\]/gi, () => crypto.randomUUID())
            .replace(/{{guid}}/gi, () => crypto.randomUUID())
            .replace(/{{uuid}}/gi, () => crypto.randomUUID());

          const now = new Date();
          const dateStr = now.toISOString().split('T')[0];
          const timeStr = now.toTimeString().split(' ')[0];

          // ArsClip custom date/time brackets
          resolved = resolved.replace(/\[DATE(?:\s+FORMAT="([^"]*)")?\]/gi, (_, fmt) => {
            return fmt ? formatDateJs(now, fmt) : dateStr;
          });
          resolved = resolved.replace(/\[DATETIME(?:\s+FORMAT="([^"]*)")?\]/gi, (_, fmt) => {
            return fmt ? formatDateJs(now, fmt) : `${dateStr} ${timeStr}`;
          });

          resolved = resolved.replace(/{{date}}/gi, dateStr).replace(/\[DATE\]/gi, dateStr);
          resolved = resolved.replace(/{{time}}/gi, timeStr).replace(/\[TIME\]/gi, timeStr);
          resolved = resolved.replace(/{{datetime}}/gi, `${dateStr} ${timeStr}`).replace(/\[DATETIME\]/gi, `${dateStr} ${timeStr}`);
          resolved = resolved.replace(/{{selection}}|\[SELECTION\]/gi, () => selection);

          let rawClipboard = clipQueue[0] || '';

          // ArsClip [NEWCLIP="..."] - inserts a new item into queue
          resolved = resolved.replace(/\[NEWCLIP="([^"]*)"\]/gi, (_, clipText) => {
            clipQueue.unshift(clipText);
            return '';
          });

          // ArsClip [PUSHCLIPBOARD] - pushes active clipboard to top of queue
          if (resolved.includes('[PUSHCLIPBOARD]')) {
            clipQueue.unshift(rawClipboard);
            resolved = resolved.replace(/\[PUSHCLIPBOARD\]/gi, '');
          }

          // ArsClip [POPFIRST] - sets clipboard to first item in queue
          if (resolved.includes('[POPFIRST]')) {
            if (clipQueue.length > 0) {
              rawClipboard = clipQueue.shift() || '';
            }
            resolved = resolved.replace(/\[POPFIRST\]/gi, '');
          }

          // ArsClip [POPLAST] - sets clipboard to last item in queue
          if (resolved.includes('[POPLAST]')) {
            if (clipQueue.length > 0) {
              rawClipboard = clipQueue.pop() || '';
            }
            resolved = resolved.replace(/\[POPLAST\]/gi, '');
          }

          // ArsClip [MOVECLIP=from TO=to]
          resolved = resolved.replace(/\[MOVECLIP(?:[:=]|=")?(\d+)"?\s+TO(?:[:=]|=")?(\d+)"?\]/gi, (_, fromStr, toStr) => {
            const from = parseInt(fromStr, 10);
            const to = parseInt(toStr, 10);
            if (from >= 0 && from < clipQueue.length && to >= 0 && to < clipQueue.length && from !== to) {
              const [item] = clipQueue.splice(from, 1);
              clipQueue.splice(to, 0, item);
            }
            return '';
          });

          // ArsClip [DELETECLIP=N] or [DELETECLIP:N]
          resolved = resolved.replace(/\[DELETECLIP(?:[:=](\d+))?\]/gi, (_, idxStr) => {
            const idx = parseInt(idxStr || '0', 10);
            if (idx >= 0 && idx < clipQueue.length) {
              clipQueue.splice(idx, 1);
            }
            return '';
          });

          // ArsClip [CLEARPOPUP]
          if (resolved.includes('[CLEARPOPUP]')) {
            clipQueue = [];
            resolved = resolved.replace(/\[CLEARPOPUP\]/gi, '');
          }

          // ArsClip [CLEARREMOVED]
          if (resolved.includes('[CLEARREMOVED]')) {
            resolved = resolved.replace(/\[CLEARREMOVED\]/gi, '');
          }

          // ArsClip [PREPENDCLIPBOARD="prefix"] and [APPENDCLIPBOARD="suffix"]
          resolved = resolved.replace(/\[PREPENDCLIPBOARD="([^"]*)"\]/gi, (_, prefix) => {
            rawClipboard = prefix + rawClipboard;
            return '';
          });
          resolved = resolved.replace(/\[APPENDCLIPBOARD="([^"]*)"\]/gi, (_, suffix) => {
            rawClipboard = rawClipboard + suffix;
            return '';
          });

          // ArsClip [CLIPBOARDSPLIT SEPARATOR="..."] and [SPLITPIECE=N]
          let splitPieces = [];
          const splitRegex = /\[CLIPBOARDSPLIT(?:\s+SEPARATOR=|\s*=)?"([^"]*)"\]/i;
          const splitMatch = splitRegex.exec(resolved);
          if (splitMatch) {
            let sep = splitMatch[1];
            if (sep === '\\n') sep = '\n';
            else if (sep === '\\t') sep = '\t';
            else if (sep === '') sep = ',';
            splitPieces = rawClipboard.split(quote(sep));
            resolved = resolved.replace(splitRegex, '');
          }
          resolved = resolved.replace(/\[SPLITPIECE(?:[:=](\d+))?\]/gi, (_, idxStr) => {
            const idx = parseInt(idxStr || '0', 10);
            return splitPieces[idx] ?? '';
          });

          // ArsClip [TOCLIPBOARD=index] and [CLEAR]
          resolved = resolved.replace(/\[TOCLIPBOARD(?:=(\d+))?\]/gi, (_, idxStr) => {
            const idx = parseInt(idxStr || '0', 10);
            if (clipQueue[idx]) {
              rawClipboard = clipQueue[idx];
            }
            return '';
          });
          if (resolved.includes('[CLEAR]')) {
            rawClipboard = '';
            resolved = resolved.replace(/\[CLEAR\]/gi, '');
          }

          // ArsClip [POPUPITEM=N] / [POPUPITEM:N]
          resolved = resolved.replace(/\[POPUPITEM(?:[:=](\d+))?\]/gi, (_, idxStr) => {
            const idx = parseInt(idxStr || '0', 10);
            return clipQueue[idx] || '';
          });

          // ArsClip [PINNEDITEM=N] / [PINNEDITEM:N]
          resolved = resolved.replace(/\[PINNEDITEM(?:[:=](\d+))?\]/gi, (_, idxStr) => {
            const idx = parseInt(idxStr || '0', 10);
            return clipQueue.length > 0 ? (clipQueue[clipQueue.length - 1 - idx] || '') : '';
          });

          // Case-sensitive find & replace: [CLIPBOARDFINDCASE="..." REPLACE="..."]
          const cbFindCaseRegex = /\[(?:CLIPBOARDFINDCASE|CLIPBOARDCASEFIND)="([^"]*)"\s+REPLACE="([^"]*)"\]/g;
          let caseMatch;
          while ((caseMatch = cbFindCaseRegex.exec(resolved)) !== null) {
            const target = unescapeJs(caseMatch[1]);
            const repl = unescapeJs(caseMatch[2]);
            rawClipboard = rawClipboard.replace(findQuoted(target, 'g'), () => repl);
            if (clipQueue.length > 0) clipQueue[0] = rawClipboard;
          }
          resolved = resolved.replace(cbFindCaseRegex, '');

          // Case-insensitive find & replace: [CLIPBOARDFIND="..." REPLACE="..."]
          const cbFindRegex = /\[CLIPBOARDFIND="([^"]*)"\s+REPLACE="([^"]*)"\]/gi;
          let findMatch;
          while ((findMatch = cbFindRegex.exec(resolved)) !== null) {
            const target = unescapeJs(findMatch[1]);
            const repl = unescapeJs(findMatch[2]);
            rawClipboard = rawClipboard.replace(findQuoted(target, 'gi'), () => repl);
            if (clipQueue.length > 0) {
              clipQueue[0] = rawClipboard;
            }
          }
          resolved = resolved.replace(cbFindRegex, '');

          // ArsClip clipboard casing transforms
          if (resolved.includes('[CLIPBOARDUPPER]')) {
            rawClipboard = rawClipboard.toUpperCase();
            resolved = resolved.replace(/\[CLIPBOARDUPPER\]/gi, '');
          }
          if (resolved.includes('[CLIPBOARDLOWER]')) {
            rawClipboard = rawClipboard.toLowerCase();
            resolved = resolved.replace(/\[CLIPBOARDLOWER\]/gi, '');
          }
          if (resolved.includes('[CLIPBOARDCAPWORDS]')) {
            rawClipboard = rawClipboard.replace(/\b\w/g, c => c.toUpperCase());
            resolved = resolved.replace(/\[CLIPBOARDCAPWORDS\]/gi, '');
          }
          if (resolved.includes('[CLIPBOARDINVERSE]')) {
            rawClipboard = inverseCaseJs(rawClipboard);
            resolved = resolved.replace(/\[CLIPBOARDINVERSE\]/gi, '');
          }
          if (resolved.includes('[TRIMCLIPBOARD]') || resolved.includes('[CLIPBOARDTRIM]')) {
            rawClipboard = rawClipboard.trim();
            resolved = resolved.replace(/\[(?:TRIMCLIPBOARD|CLIPBOARDTRIM)\]/gi, '');
          }

          // ArsClip Split Loop & Handlebars split loop
          resolved = resolved.replace(/(?:\[CLIPBOARDSPLIT(?:\s+SEPARATOR="([^"]*)")?\]\s*)?\[SPLITLOOP\]([\s\S]*?)\[\/SPLITLOOP\]/gi, (_, sepStr, body) => {
            const sep = sepStr ? unescapeJs(sepStr) : '\n';
            const items = rawClipboard.split(quote(sep)).map(s => s.trim()).filter(Boolean);
            return items.map((item, idx) => {
              return body
                .replaceAll('[ITEM]', () => item)
                .replaceAll('{{item}}', () => item)
                .replaceAll('[INDEX]', idx + 1)
                .replaceAll('{{index}}', idx + 1)
                .replaceAll('[INDEX0]', idx)
                .replaceAll('{{index0}}', idx);
            }).join('');
          });

          resolved = resolved.replace(/\{\{#split\s*(?:clipboard|clip:(\d+))?(?:\s+separator="([^"]*)")?\}\}([\s\S]*?)\{\{\/split\}\}/gi, (_, clipIdx, sepStr, body) => {
            const cIdx = clipIdx ? parseInt(clipIdx, 10) : 0;
            const textToSplit = clipQueue[cIdx] || rawClipboard;
            const sep = sepStr ? unescapeJs(sepStr) : '\n';
            const items = textToSplit.split(quote(sep)).map(s => s.trim()).filter(Boolean);
            return items.map((item, idx) => {
              return body
                .replaceAll('{{item}}', () => item)
                .replaceAll('[ITEM]', () => item)
                .replaceAll('{{index}}', idx + 1)
                .replaceAll('[INDEX]', idx + 1)
                .replaceAll('{{index0}}', idx)
                .replaceAll('[INDEX0]', idx);
            }).join('');
          });

          // Multi-clip and PopClip sequential resolution
          let popCursor = 0;
          resolved = resolved.replace(/{{popclip(?:\s*\|\s*([^}]+))?}}/gi, (_, filter) => {
            const val = clipQueue[popCursor] || '';
            popCursor++;
            return filter ? filterQuoted(val, filter) : val;
          });
          resolved = resolved.replace(/\[POPCLIP\]/gi, () => {
            const val = clipQueue[popCursor] || '';
            popCursor++;
            return val;
          });

          resolved = resolved.replace(/{{clip:(\d+)(?:\s*\|\s*([^}]+))?}}/gi, (_, idxStr, filter) => {
            const idx = parseInt(idxStr, 10) || 0;
            const val = clipQueue[idx] || '';
            return filter ? filterQuoted(val, filter) : val;
          });
          resolved = resolved.replace(/\[CLIPBOARD\((\d+)\)\]/gi, (_, idxStr) => {
            const idx = parseInt(idxStr, 10) || 0;
            return clipQueue[idx] || '';
          });

          resolved = resolved.replace(/\[CLIPBOARD\]|{{clipboard}}/gi, () => rawClipboard);

          const vars = Object.fromEntries(Object.entries(message.variables || {}).map(([k, v]) => [k, v == null ? v : quoteOutside(v)]));
          for (const [k, v] of Object.entries(vars)) {
            const reg = new RegExp(`{{${k}(?:\\s*\\|\\s*([^}]+))?}}|\\[PROMPT:${k}\\]`, 'gi');
            resolved = resolved.replace(reg, (match, filter) => {
              return filter ? filterQuoted(v, filter) : v;
            });
          }

          // Extract variable specs in fallback
          const variableSpecs = [];
          const promptOptionsRegex = /\[PROMPTOPTIONS="([^"]+)"(?:\s+CHOICES="([^"]*)")?(?:\s+DEFAULT="([^"]*)")?\]/gi;
          let poMatch;
          while ((poMatch = promptOptionsRegex.exec(message.text || '')) !== null) {
            const name = poMatch[1];
            const choices = poMatch[2] ? poMatch[2].split('|').map(s => s.trim()) : [];
            const defaultVal = poMatch[3] || (choices[0] || '');
            variableSpecs.push({
              name,
              var_type: choices.length > 0 ? 'choice' : 'text',
              default_val: defaultVal,
              choices
            });
          }

          // ArsClip [PROMPT="..."] and [PROMPTOPTIONS="..."]
          const arsRegex = /\[(PROMPT(?:OPTIONS)?="([^"]+)"[^\]]*)\]/gi;
          resolved = resolved.replace(arsRegex, (fullMatch, inside, title) => {
            if (vars[title] !== undefined && vars[title] !== null) {
              return vars[title];
            }
            return fullMatch;
          });

          // Check for missing variables
          const missingVariables = [];
          const remainingVarRegex = /{{([a-zA-Z0-9_]+)(?:\s*\|[^}]*)?}}|\[PROMPT:"?([^"\]]+)"?\]|\[PROMPT(?:OPTIONS)?="([^"]+)"[^\]]*\]/g;
          let mMatch;
          while ((mMatch = remainingVarRegex.exec(resolved)) !== null) {
            const varName = mMatch[1] || mMatch[2] || mMatch[3];
            if (varName && !['clipboard', 'selection', 'item', 'index', 'index0', 'date', 'time', 'datetime', 'url', 'title', 'domain', 'guid', 'uuid', 'random'].includes(varName.toLowerCase())) {
              if (!missingVariables.includes(varName)) {
                missingVariables.push(varName);
              }
            }
          }

          sendResponse({
            success: true,
            resolved: unquote(resolved),
            missingVariables,
            variableSpecs,
            autoSubmit,
            problem,
            clipboardOnly,
            disableMonitoring,
            mimic,
            mimicDelay
          });
          break;
        }

        case 'ADD_IGNORED_DOMAIN': {
          const site = siteHost(message.domain);
          if (!site) {
            sendResponse({ success: false, error: 'That is not a site address. Type a site such as mybank.example.' });
            break;
          }
          const data = await chrome.storage.local.get(['custom_ignored_domains']);
          const current = data.custom_ignored_domains || [];
          if (!current.includes(site)) {
            current.push(site);
            await chrome.storage.local.set({ custom_ignored_domains: current });
          }
          sendResponse({ success: true, site, customIgnoredDomains: current });
          break;
        }

        case 'REMOVE_IGNORED_DOMAIN': {
          const site = siteHost(message.domain);
          const data = await chrome.storage.local.get(['custom_ignored_domains']);
          const current = (data.custom_ignored_domains || []).filter(d => d !== site);
          await chrome.storage.local.set({ custom_ignored_domains: current });
          sendResponse({ success: true, customIgnoredDomains: current });
          break;
        }

        case 'GET_SECURITY_STATUS': {
          const data = await chrome.storage.local.get(['custom_ignored_domains']);
          sendResponse({
            success: true,
            zeroTelemetry: true,
            encryptionActive: true,
            customIgnoredDomains: data.custom_ignored_domains || [],
            builtInIgnoredDomains: BUILT_IN_BLOCKED_SITES
          });
          break;
        }

        case 'SAVE_PROMPT': {
          const { id, text, category } = message.prompt;
          // An id that is in the library edits that prompt.
          const change = { type: 'save_prompt', id: id || crypto.randomUUID(), text, category };
          sendResponse(await inTurn(() => savePrompt(change, message.prompt)));
          break;
        }

        case 'DELETE_PROMPT': {
          const change = { type: 'delete_prompt', id: message.id };
          sendResponse(await inTurn(() => changePrompt(change, prompts => prompts.filter(p => p.id !== message.id))));
          break;
        }

        case 'TOGGLE_FAVORITE': {
          sendResponse(await inTurn(async () => {
            const { prompts = [] } = await chrome.storage.local.get(['prompts']);
            const is_favorite = !prompts.find(p => p.id === message.id)?.is_favorite;
            const done = await changePrompt({ type: 'toggle_favorite', id: message.id, is_favorite }, kept =>
              kept.map(p => (p.id === message.id ? { ...p, is_favorite } : p)));
            return { ...done, is_favorite };
          }));
          break;
        }

        case 'INJECT_INTO_ACTIVE_TAB': {
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (!tab?.id) {
            sendResponse({ success: false, error: 'No active tab found' });
            return;
          }
          await ensureContentScript(tab.id);
          chrome.tabs.sendMessage(tab.id, {
            action: 'INJECT_TEXT',
            text: message.text,
            auto_submit: !!message.auto_submit
          }, (res) => {
            // No answer means the page script did not insert anything.
            sendResponse(res || { success: false, error: chrome.runtime.lastError?.message || 'The page did not answer' });
          });
          break;
        }

        case 'COPY_TO_CLIPBOARD': {
          await recordRecentClip(message.text);
          try {
            const resp = await sendNative({
              type: 'copy_to_clipboard',
              text: message.text
            });
            if (resp && resp.status === 'ok') {
              sendResponse({ success: true });
              return;
            }
          } catch {
            // Native host unavailable; client clipboard fallback
          }
          sendResponse({ success: true });
          break;
        }

        // The side panel reads the browser's clipboard itself when the helper is not running; this applies
        // the same secret check to what it read.
        case 'LOOKS_SECRET': {
          sendResponse({ success: true, secret: isSensitiveClipboard(message.text) });
          break;
        }

        case 'GET_CLIPBOARD': {
          let clipboard = '';
          let fromHelper = false; // the helper answered: its answer stands, even when it withholds a secret
          let withheld = false;
          try {
            const resp = await sendNative({ type: 'get_clipboard' });
            if (resp && resp.status === 'ok' && resp.data) {
              fromHelper = true;
              withheld = !!resp.data.is_sensitive;
              clipboard = withheld ? '' : (resp.data.text || '');
            }
          } catch {
            // Native host unavailable
          }

          const stored = await chrome.storage.local.get(['recent_clips']);
          const recentClips = (stored.recent_clips || []).filter(c => !isSensitiveClipboard(c));

          sendResponse({
            success: true,
            clipboard,
            fromHelper,
            withheld,
            recentClips
          });
          break;
        }

        default:
          sendResponse({ success: false, error: 'Unknown action' });
      }
    } catch (err) {
      sendResponse({ success: false, error: err.message });
    }
  })();
  return true; // Keep message channel open for async response
});
