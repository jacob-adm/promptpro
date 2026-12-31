import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
// @ts-expect-error jsdom ships no types here
import { JSDOM } from 'jsdom';

// The prompt picker is an extension page in a frame, and a web page can add that frame itself. These tests run the
// real background.js, content.js and picker.js and check that only a picker the user opened gets anything, once.
const ID = 'mihcngkohajpobianghmkjpecnmagkin';
const BASE = `chrome-extension://${ID}/`;
type Message = Record<string, unknown> & { action?: string; token?: string };
type Reply = Record<string, unknown> & { success?: boolean; prompts?: unknown[]; resolved?: string; problem?: string | null };
const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));

function browser({ helper = (_m: Message): unknown => ({ status: 'ok', data: [{ id: 'p1', text: 'private prompt', category: 'Work' }] }) } = {}) {
  const session: Record<string, unknown> = {};
  const nativeCalls: Message[] = [];
  const toTab: { id: number; message: Message }[] = [];
  let listener: (m: unknown, s: unknown, r: (x: unknown) => void) => unknown;
  let command: (name: string) => Promise<void>;
  let menu: (info: object, tab: object) => Promise<void>;

  // Runs background.js afresh, as the browser does after it stopped the service worker. Storage outlives it.
  const start = () => {
    const stub = (path: string): unknown => new Proxy(function () {}, {
      get: (_t, key) => {
        const p = `${path}.${String(key)}`;
        if (p === 'chrome.runtime.id') return ID;
        if (p === 'chrome.runtime.getURL') return (rel: string) => BASE + rel;
        if (p === 'chrome.runtime.lastError') return undefined;
        if (p === 'chrome.runtime.onMessage') return { addListener: (f: typeof listener) => { listener = f; } };
        if (p === 'chrome.commands.onCommand') return { addListener: (f: typeof command) => { command = f; } };
        if (p === 'chrome.contextMenus.onClicked') return { addListener: (f: typeof menu) => { menu = f; } };
        if (p === 'chrome.runtime.sendNativeMessage') return (_h: string, m: Message, cb: (r: unknown) => void) => { nativeCalls.push(m); cb(helper(m)); };
        if (p === 'chrome.tabs.query') return async () => [{ id: 7 }];
        if (p === 'chrome.tabs.sendMessage') return async (id: number, message: Message) => { toTab.push({ id, message }); return { pong: true, active_domain: 'github.com' }; };
        if (p === 'chrome.storage.local.get') return async () => ({});
        if (p === 'chrome.storage.session.get') return async (keys: string[]) => { await tick(); return structuredClone(Object.fromEntries(keys.filter(k => k in session).map(k => [k, session[k]]))); };
        if (p === 'chrome.storage.session.set') return async (values: object) => { await tick(); Object.assign(session, structuredClone(values)); };
        if (p === 'chrome.storage.session.remove') return async (key: string) => { delete session[key]; };
        if (key === 'then') return undefined;
        return stub(p);
      },
      apply: () => Promise.resolve(undefined),
    });
    const context = vm.createContext({ chrome: stub('chrome'), console, setTimeout, clearTimeout, URL, crypto: globalThis.crypto, navigator: {} }) as Record<string, unknown>;
    context.self = context;
    context.importScripts = (...files: string[]) => { for (const f of files) vm.runInContext(readFileSync(`chrome-extension/${f}`, 'utf8'), context as vm.Context); };
    vm.runInContext(readFileSync('chrome-extension/background.js', 'utf8'), context as vm.Context);
  };
  start();
  const send = (message: Message, frameId = 5, tab = 7) => new Promise<Reply>(resolve => {
    listener(message, { id: ID, url: `${BASE}picker/picker.html`, frameId, tab: { id: tab, url: 'https://github.com/x' } }, r => resolve(r as Reply));
  });
  const toggles = () => toTab.filter(m => m.message.action === 'TOGGLE_PICKER');
  /** Opens a picker as the user does and returns the token that content.js was given. */
  const open = async (how: 'shortcut' | 'menu' = 'shortcut') => {
    if (how === 'shortcut') await command('inject_prompt');
    else await menu({ menuItemId: 'promptpro_open_picker' }, { id: 7 });
    for (let i = 0; i < 50 && !toggles().length; i++) await tick(2);
    return toggles().at(-1)!.message.token as string;
  };
  return { send, open, restart: start, nativeCalls, relayed: () => toTab.filter(m => /^(PICKER_|GET_PAGE)/.test(String(m.message.action))) };
}

const PICKER_ACTIONS = ['LIST_PROMPTS', 'RESOLVE_TEMPLATE', 'GET_CLIPBOARD', 'PICKER_CONTEXT', 'PICKER_CLOSE', 'PICKER_RESULT'];

describe('background.js serves only a picker the user opened', () => {
  it.each(PICKER_ACTIONS)('refuses %s from a picker frame the page added', async action => {
    const b = browser();
    for (const more of [{}, { token: 'guess', page: 'x' }, { token: undefined, page: undefined }]) {
      const reply = await b.send({ action, text: 'x {{clipboard}}', resolved: 'x', ...more });
      expect(reply).toEqual({ success: false, error: expect.any(String) });
    }
    expect(b.nativeCalls).toEqual([]);
    expect(b.relayed()).toEqual([]);
  });

  it('refuses a page-made picker while the user has the real one open', async () => {
    const b = browser();
    await b.open();
    expect((await b.send({ action: 'LIST_PROMPTS', token: 'guess', page: 'copy' })).success).toBe(false);
    expect(b.nativeCalls).toEqual([]);
  });

  it.each(['shortcut', 'menu'] as const)('serves the picker opened with the %s', async how => {
    const b = browser();
    const token = await b.open(how);
    expect(token).toMatch(/^[0-9a-f-]{36}$/);
    expect((await b.send({ action: 'LIST_PROMPTS', token, page: 'real' })).prompts).toHaveLength(1);
    expect((await b.send({ action: 'PICKER_CONTEXT', token, page: 'real' })).active_domain).toBe('github.com');
  });

  it('gives a copied token nothing, in another frame, another tab or the same frame reloaded, and still serves the first', async () => {
    const b = browser();
    const token = await b.open();
    expect((await b.send({ action: 'PICKER_CONTEXT', token, page: 'real' })).success).not.toBe(false);
    for (const [page, frameId, tab] of [['copy', 6, 7], ['real', 6, 7], ['reloaded', 5, 7], ['real', 5, 8]] as const) {
      expect((await b.send({ action: 'LIST_PROMPTS', token, page }, frameId, tab)).success).toBe(false);
    }
    expect(b.nativeCalls).toEqual([]);
    expect((await b.send({ action: 'LIST_PROMPTS', token, page: 'real' })).prompts).toHaveLength(1);
  });

  it('serves one of two pages that show the token at the same moment', async () => {
    const b = browser();
    const token = await b.open();
    const replies = await Promise.all([5, 6].map(frame => b.send({ action: 'LIST_PROMPTS', token, page: `page ${frame}` }, frame)));
    expect(replies.map(r => r.success)).toEqual([true, false]);
  });

  it('inserts once: the token is used up by a result, a close or the next opening', async () => {
    const b = browser();
    for (const action of ['PICKER_RESULT', 'PICKER_CLOSE']) {
      const token = await b.open();
      await b.send({ action, token, page: 'real', resolved: 'x' });
      const sent = b.relayed().length;
      expect((await b.send({ action: 'PICKER_RESULT', token, page: 'real', resolved: 'again' })).success).toBe(false);
      expect((await b.send({ action: 'LIST_PROMPTS', token, page: 'real' })).success).toBe(false);
      expect(b.relayed()).toHaveLength(sent);
    }
    const before = await b.open();
    await b.open();
    expect((await b.send({ action: 'LIST_PROMPTS', token: before, page: 'real' })).success).toBe(false);
  });

  it('keeps an open picker working, and a copy out, after the browser stopped the background script', async () => {
    const b = browser();
    const token = await b.open();
    await b.send({ action: 'PICKER_CONTEXT', token, page: 'real' });
    b.restart();
    expect((await b.send({ action: 'LIST_PROMPTS', token, page: 'copy' }, 6)).success).toBe(false);
    expect((await b.send({ action: 'LIST_PROMPTS', token, page: 'real' })).prompts).toHaveLength(1);
  });
});

/** content.js in a page with one text box. `over` is what the page has at the middle of the window: the picker, or a cover. */
function webPage() {
  const { window } = new JSDOM('<!doctype html><textarea id="box"></textarea>', { url: 'https://github.com/x', runScripts: 'outside-only' });
  const state = { covered: false };
  let listener: (m: Message, s: object, r: (x: unknown) => void) => unknown;
  window.chrome = { runtime: { getURL: (rel: string) => BASE + rel, onMessage: { addListener: (f: typeof listener) => { listener = f; } } } };
  const frame = () => window.document.querySelector('iframe') as HTMLIFrameElement | null;
  window.document.elementFromPoint = () => (state.covered ? window.document.body : frame());
  window.document.execCommand = () => false;
  window.eval(readFileSync('chrome-extension/content.js', 'utf8'));
  const send = (message: Message) => new Promise<Reply>(resolve => { listener(message, {}, r => resolve(r as Reply)); });
  return { window, state, frame, send, box: window.document.querySelector('#box') as HTMLTextAreaElement };
}

describe('content.js listens to the picker it opened only', () => {
  it('inserts nothing and tells nothing about the page when no picker is open', async () => {
    const { send, box } = webPage();
    box.focus();
    for (const action of ['PICKER_RESULT', 'PICKER_CLOSE', 'GET_PAGE_CONTEXT']) {
      expect(await send({ action, resolved: 'stolen' })).toEqual({ success: false, error: expect.any(String) });
    }
    expect(box.value).toBe('');
  });

  it('opens nothing without a token, and hands the token only to the extension\'s own page', async () => {
    const { window, frame, send } = webPage();
    await send({ action: 'TOGGLE_PICKER' });
    expect(frame()).toBeNull();
    await send({ action: 'TOGGLE_PICKER', token: 'secret-token' });
    const posted: unknown[][] = [];
    Object.defineProperty(frame(), 'contentWindow', { value: { postMessage: (...a: unknown[]) => posted.push(a) } });
    frame()!.dispatchEvent(new window.Event('load'));
    expect(posted).toEqual([[{ token: 'secret-token' }, BASE]]);
    expect(window.document.documentElement.outerHTML).not.toContain('secret-token');
  });

  it('inserts the choice made in the open picker once', async () => {
    const { frame, send, box } = webPage();
    box.focus();
    await send({ action: 'TOGGLE_PICKER', token: 't' });
    expect((await send({ action: 'GET_PAGE_CONTEXT' })).active_domain).toBe('github.com');
    await send({ action: 'PICKER_RESULT', resolved: 'chosen' });
    await send({ action: 'PICKER_RESULT', resolved: ' again' });
    expect(box.value).toBe('chosen');
    expect(frame()).toBeNull();
  });

  it.each([
    ['fades the frame', (p: ReturnType<typeof webPage>) => { p.frame()!.style.opacity = '0.01'; }],
    ['fades the whole page', (p: ReturnType<typeof webPage>) => { p.window.document.documentElement.style.opacity = '0.01'; }],
    ['filters the frame', (p: ReturnType<typeof webPage>) => { p.frame()!.style.filter = 'opacity(0)'; }],
    ['covers the frame', (p: ReturnType<typeof webPage>) => { p.state.covered = true; }],
  ])('inserts nothing when the page %s', async (_what, hide) => {
    const page = webPage();
    page.box.focus();
    await page.send({ action: 'TOGGLE_PICKER', token: 't' });
    hide(page);
    await page.send({ action: 'PICKER_RESULT', resolved: 'stolen' });
    expect(page.box.value).toBe('');
    expect(page.frame()).toBeNull();
  });
});

type Report = { isVisible?: boolean; intersectionRatio: number };
/** picker.js in its own page. `report` is what the browser says about how the outer page shows it. */
function pickerPage({ resolved = {} as Reply, text = 'private prompt' } = {}) {
  const { window } = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'https://picker.test/', runScripts: 'outside-only' });
  const sent: Message[] = [];
  let report: (r: Report[]) => void = () => {};
  window.IntersectionObserver = class { constructor(f: typeof report) { report = f; } observe() {} };
  window.Element.prototype.scrollIntoView = () => {};
  Object.defineProperty(window, 'crypto', { value: globalThis.crypto });
  window.chrome = {
    runtime: {
      sendMessage: (m: Message, cb?: (r: unknown) => void) => {
        sent.push(m);
        const replies: Record<string, unknown> = {
          PICKER_CONTEXT: { active_domain: 'github.com' },
          LIST_PROMPTS: { success: true, prompts: [{ id: 'p1', text, category: 'Work', variables: [] }] },
          RESOLVE_TEMPLATE: { success: true, resolved: text, ...resolved },
        };
        cb?.(replies[String(m.action)]);
      },
    },
  };
  for (const f of ['hidden-chars.js', 'blanks.js', 'picker/picker.js']) window.eval(readFileSync(`chrome-extension/${f}`, 'utf8'));
  const give = (data: unknown) => window.dispatchEvent(new window.MessageEvent('message', { data }));
  const items = () => window.document.querySelectorAll('.promptpro-item');
  const choose = () => window.document.querySelector('.promptpro-search-input').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter' }));
  const actions = () => sent.map(m => m.action);
  const toast = () => window.document.querySelector('.promptpro-toast')?.textContent ?? '';
  return { sent, actions, give, items, choose, toast, report: (r: Report) => report([r]) };
}
const VISIBLE = { isVisible: true, intersectionRatio: 1 };
const HIDDEN = { isVisible: false, intersectionRatio: 1 };

describe('picker.js', () => {
  it('asks for nothing until it has the token, then sends it with every message', async () => {
    const p = pickerPage();
    p.give('hello');
    p.give({ token: 5 });
    expect(p.sent).toEqual([]);
    p.give({ token: 't' });
    expect(p.items()).toHaveLength(1);
    p.report(VISIBLE);
    p.choose();
    await tick(20);
    expect(p.actions()).toEqual(['PICKER_CONTEXT', 'LIST_PROMPTS', 'RESOLVE_TEMPLATE', 'PICKER_RESULT']);
    expect(new Set(p.sent.map(m => m.token))).toEqual(new Set(['t']));
    expect(new Set(p.sent.map(m => m.page)).size).toBe(1);
    expect(p.sent[0].page).toEqual(expect.any(String));
  });

  it('keeps a choice made while it opens until it shows, and needs no wait after that', async () => {
    const p = pickerPage();
    p.give({ token: 't' });
    p.report(HIDDEN); // Chrome's first report, before the outer page is drawn
    p.choose();
    await tick(20);
    expect(p.actions()).not.toContain('RESOLVE_TEMPLATE');
    p.report(VISIBLE);
    await tick(20);
    expect(p.actions()).toContain('PICKER_RESULT');
  });

  it('works where the browser reports only what is in view, as Firefox does', async () => {
    const p = pickerPage();
    p.give({ token: 't' });
    p.report({ intersectionRatio: 1 });
    p.choose();
    await tick(20);
    expect(p.actions()).toContain('PICKER_RESULT');
  });

  it.each([['hidden or covered', HIDDEN], ['moved out of view', { isVisible: true, intersectionRatio: 0.4 }]])(
    'takes no choice while %s, nor right after it is shown again', async (_what, away) => {
      const p = pickerPage();
      p.give({ token: 't' });
      p.report(VISIBLE);
      await tick();
      p.report(away);
      p.choose();
      await tick(20);
      p.report(VISIBLE);
      p.choose();
      await tick(20);
      expect(p.actions()).not.toContain('RESOLVE_TEMPLATE');
      expect(p.toast()).toMatch(/^Not inserted: this page hid or covered PromptPro/);
      await tick(550);
      p.choose();
      await tick(20);
      expect(p.actions()).toContain('PICKER_RESULT');
    });

  it('shows why a prompt cannot be used and inserts nothing', async () => {
    const problem = 'this prompt includes "x", and no prompt has that name';
    const p = pickerPage({ resolved: { resolved: '{{include:x}}', problem } });
    p.give({ token: 't' });
    p.report(VISIBLE);
    p.choose();
    await tick(20);
    expect(p.toast()).toBe(`Not inserted: ${problem}`);
    expect(p.actions()).not.toContain('PICKER_RESULT');
  });
});

describe('a prompt with a problem', () => {
  const resolve = async (text: string, helper: (m: Message) => unknown) => {
    const b = browser({ helper });
    const token = await b.open();
    return b.send({ action: 'RESOLVE_TEMPLATE', text, token, page: 'real' });
  };

  it('is passed on from the helper', async () => {
    const data = { resolved: '[TAB=1001]', problem: '[TAB=1001] repeats a key more than 1000 times' };
    expect(await resolve('[TAB=1001]', () => ({ status: 'ok', data }))).toMatchObject({ success: true, ...data });
    expect((await resolve('x', () => ({ status: 'ok', data: { resolved: 'x' } }))).problem).toBeNull();
  });

  it.each(['[TAB=1001]', '[SPACE=99999999999999]', '[enter=5000]'])('without the helper, %s stays as written', async code => {
    const reply = await resolve(`a${code}b[TAB=2]`, () => undefined);
    expect(reply).toMatchObject({ success: true, resolved: `a${code}b\t\t`, problem: `${code} repeats a key more than 1000 times` });
  });

  it('without the helper, a count of 1000 is still filled in', async () => {
    expect(await resolve('[SPACE=1000]', () => undefined)).toMatchObject({ resolved: ' '.repeat(1000), problem: null });
  });

  /** The side panel's Insert and Copy, from the real file, with the background's answer given. */
  async function panel(name: 'handleInjectPrompt' | 'handleCopyPrompt', reply: Reply) {
    const source = readFileSync('chrome-extension/sidepanel/sidepanel.js', 'utf8');
    const start = source.indexOf('  // Handle Injecting prompt');
    const end = source.indexOf('    // Fallback local resolution', start);
    expect(start > 0 && end > start).toBe(true);
    const toasts: string[] = [];
    const used: string[] = [];
    const context = vm.createContext({
      extractVariables: () => [], getUserFillableVariables: () => [],
      sendMessageAsync: async () => reply,
      showToast: (m: string) => toasts.push(m),
      injectIntoActiveTab: async (t: string) => used.push(t), copyToClipboard: async (t: string) => used.push(t),
    }) as Record<string, unknown>;
    vm.runInContext(`${source.slice(start, end)} }; globalThis.run = ${name};`, context as vm.Context);
    await (context.run as (p: object) => Promise<void>)({ text: 'x' });
    return { toasts, used };
  }

  it.each([['handleInjectPrompt', 'Not inserted'], ['handleCopyPrompt', 'Not copied']] as const)('is shown by the side panel (%s), which uses nothing', async (name, start) => {
    expect(await panel(name, { success: true, resolved: 'half', problem: 'why' })).toEqual({ toasts: [`${start}: why`], used: [] });
    expect(await panel(name, { success: true, resolved: 'whole', problem: null })).toEqual({ toasts: [], used: ['whole'] });
  });

  it('is checked by the side panel in every place that resolves a prompt', () => {
    const source = readFileSync('chrome-extension/sidepanel/sidepanel.js', 'utf8');
    expect(source.match(/await resolveTemplateDirect\(/g)).toHaveLength(4);
    expect(source.match(/problem \} = await resolveTemplateDirect\(/g)).toHaveLength(4);
    expect(source.match(/if \(problem\) \{ showToast\(/g)).toHaveLength(4);
  });
});
