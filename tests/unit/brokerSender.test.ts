import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Loads the real chrome-extension/background.js against a stand-in `chrome` and drives its message
// broker with the three kinds of sender Chrome reports: the side panel, the picker frame and a page's
// content script.
const ID = 'mihcngkohajpobianghmkjpecnmagkin';
const BASE = `chrome-extension://${ID}/`;

function loadBroker(native: { reply?: unknown; error?: string } = {}) {
  let listener: ((m: unknown, s: unknown, r: (x: unknown) => void) => unknown) | undefined;
  const nativeCalls: unknown[] = [];
  const stored: { prompts?: { id: string }[] } = { prompts: [{ id: 'p1' }, { id: 'p2' }] };
  const stub = (path: string): unknown => new Proxy(function () {}, {
    get: (_t, key) => {
      const p = `${path}.${String(key)}`;
      if (p === 'chrome.runtime.id') return ID;
      if (p === 'chrome.runtime.getURL') return (rel: string) => BASE + rel;
      if (p === 'chrome.runtime.lastError') return native.error ? { message: native.error } : undefined;
      if (p === 'chrome.runtime.onMessage') return { addListener: (f: typeof listener) => { listener = f; } };
      if (p === 'chrome.runtime.sendNativeMessage') {
        return (_host: string, msg: unknown, cb: (r: unknown) => void) => { nativeCalls.push(msg); cb(native.error ? undefined : native.reply ?? { status: 'ok', data: [] }); };
      }
      // A picker the user opened: pickerAccess.test.ts checks who gets such a token.
      if (p === 'chrome.storage.session.get') return async () => ({ 'picker:7': { token: 't' } });
      if (p === 'chrome.storage.local.get') return async () => ({ ...stored });
      if (p === 'chrome.storage.local.set') return async (values: object) => { Object.assign(stored, values); };
      if (key === 'then') return undefined;
      return stub(p);
    },
    apply: () => Promise.resolve(undefined),
  });
  const context = vm.createContext({ chrome: stub('chrome'), console, setTimeout, clearTimeout, URL, crypto: globalThis.crypto, navigator: {} });
  (context as { self: unknown }).self = context;
  (context as { importScripts: (...f: string[]) => void }).importScripts = (...files: string[]) => {
    for (const f of files) vm.runInContext(readFileSync(`chrome-extension/${f}`, 'utf8'), context);
  };
  vm.runInContext(readFileSync('chrome-extension/background.js', 'utf8'), context);
  const send = (message: object, sender: object) => new Promise<{ success?: boolean; isNative?: boolean }>(resolve => {
    listener!(message, sender, r => resolve(r as { success?: boolean; isNative?: boolean }));
  });
  return { send, nativeCalls, stored };
}

const sidePanel = { id: ID, url: `${BASE}sidepanel/sidepanel.html` };
const picker = { id: ID, url: `${BASE}picker/picker.html`, tab: { id: 7, url: 'https://github.com/x' } };
const opened = { token: 't', page: 'real' };
const contentScript = { id: ID, url: 'https://github.com/x', tab: { id: 7, url: 'https://github.com/x' } };

const PRIVILEGED = [
  'LIST_PROMPTS', 'RESOLVE_TEMPLATE', 'SAVE_PROMPT', 'DELETE_PROMPT', 'TOGGLE_FAVORITE', 'GET_CLIPBOARD',
  'COPY_TO_CLIPBOARD',
  'ADD_IGNORED_DOMAIN', 'REMOVE_IGNORED_DOMAIN', 'GET_SECURITY_STATUS', 'INJECT_INTO_ACTIVE_TAB', 'CHECK_STATUS',
];

describe('extension message broker senders', () => {
  it.each(PRIVILEGED)('refuses %s from a page content script without reaching the helper', async action => {
    const { send, nativeCalls } = loadBroker();
    const resp = await send({ action, id: 'p1', text: 'x', domain: 'example.com' }, contentScript);
    expect(resp.success).toBe(false);
    expect(nativeCalls).toEqual([]);
  });

  it.each(['PUSH_CLIP', 'POP_CLIP', 'GET_CLIP_QUEUE', 'REMOVE_CLIP_AT', 'CLEAR_CLIP_QUEUE'])(
    'answers %s as unknown even from the side panel: nothing in the extension sends it', async action => {
      const { send } = loadBroker();
      expect(await send({ action, text: 'x', index: 0 }, sidePanel)).toEqual({ success: false, error: 'Unknown action' });
    });

  it.each([
    ['ghp_1234567890abcdefghijklmnopqrstuv', true, ''],
    ['a plain note', false, 'a plain note'],
  ])('says whether the helper withheld the clipboard (%s)', async (text, withheld, clipboard) => {
    const { send } = loadBroker({ reply: { status: 'ok', data: { text, is_sensitive: withheld } } });
    expect(await send({ action: 'GET_CLIPBOARD' }, sidePanel)).toMatchObject({ success: true, fromHelper: true, withheld, clipboard });
  });

  it('refuses library writes from the picker, which only reads and resolves', async () => {
    const { send, nativeCalls } = loadBroker();
    for (const action of ['SAVE_PROMPT', 'DELETE_PROMPT', 'REMOVE_IGNORED_DOMAIN', 'COPY_TO_CLIPBOARD']) {
      expect((await send({ action, id: 'p1', text: 'x' }, picker)).success).toBe(false);
    }
    expect(nativeCalls).toEqual([]);
  });

  it('still serves the side panel and the picker', async () => {
    const { send } = loadBroker();
    expect((await send({ action: 'LIST_PROMPTS' }, sidePanel)).success).toBe(true);
    expect((await send({ action: 'LIST_PROMPTS', ...opened }, picker)).success).toBe(true);
    expect((await send({ action: 'DELETE_PROMPT', id: 'p1' }, sidePanel)).success).toBe(true);
  });
});

describe('deleting a prompt from the side panel', () => {
  const del = { action: 'DELETE_PROMPT', id: 'p1' };

  it('says the library was updated when the helper deleted it', async () => {
    const { send, stored } = loadBroker();
    expect(await send(del, sidePanel)).toEqual({ success: true, isNative: true });
    expect(stored.prompts).toEqual([{ id: 'p2' }]);
  });

  it('says only this browser was updated when the helper cannot be reached', async () => {
    const { send, stored } = loadBroker({ error: 'Specified native messaging host not found.' });
    expect(await send(del, sidePanel)).toEqual({ success: true, isNative: false });
    expect(stored.prompts).toEqual([{ id: 'p2' }]);
  });

  it('keeps the prompt and reports failure when the helper refuses', async () => {
    const { send, stored } = loadBroker({ reply: { status: 'error', error: 'database is locked' } });
    expect((await send(del, sidePanel)).success).toBe(false);
    expect(stored.prompts).toEqual([{ id: 'p1' }, { id: 'p2' }]);
  });

  it('never opens a browser dialog, which would stop the panel until it is answered', () => {
    for (const file of ['sidepanel/sidepanel.js', 'picker/picker.js', 'content.js', 'background.js']) {
      const code = readFileSync(`chrome-extension/${file}`, 'utf8').replace(/^\s*\/\/.*$/gm, '');
      expect(code, file).not.toMatch(/(?<![\w.])(?:window\.)?(?:confirm|alert|prompt)\(/);
    }
  });
});

describe('changes made while the library cannot be reached', () => {
  const offline = 'Specified native messaging host not found.';
  const save = (id: string, text: string, more = {}) => ({ action: 'SAVE_PROMPT', prompt: { id, text, category: 'Writing', ...more } });

  it('are sent in order, once, before the library is listed', async () => {
    const native: { reply?: unknown; error?: string } = { error: offline };
    const { send, nativeCalls, stored } = loadBroker(native);
    expect(await send(save('n1', 'first draft', { is_favorite: true }), sidePanel)).toMatchObject({ success: true, isNative: false });
    await send(save('n1', 'final'), sidePanel);
    await send({ action: 'TOGGLE_FAVORITE', id: 'p1' }, sidePanel);
    await send({ action: 'DELETE_PROMPT', id: 'p2' }, sidePanel);
    expect(stored.prompts).toMatchObject([{ id: 'n1', text: 'final', is_favorite: true }, { id: 'p1', is_favorite: true }]);

    native.error = undefined;
    nativeCalls.length = 0;
    await Promise.all([send({ action: 'LIST_PROMPTS' }, sidePanel), send({ action: 'LIST_PROMPTS', ...opened }, picker)]);
    expect(nativeCalls).toMatchObject([
      { type: 'save_prompt', id: 'n1', text: 'final' },
      { type: 'get_prompt', id: 'n1' },
      { type: 'toggle_favorite', id: 'n1' },
      { type: 'get_prompt', id: 'p1' },
      { type: 'toggle_favorite', id: 'p1' },
      { type: 'delete_prompt', id: 'p2' },
      { type: 'list_prompts' },
      { type: 'list_prompts' },
    ]);
  });

  it('keep a save the library refuses, and list the browser copy that has it', async () => {
    const native: { reply?: unknown; error?: string } = { reply: { status: 'error', error: 'database is locked' } };
    const { send, nativeCalls, stored } = loadBroker(native);
    expect(await send(save('n1', 'kept'), sidePanel)).toMatchObject({ success: true, isNative: false });
    expect(await send({ action: 'LIST_PROMPTS' }, sidePanel)).toMatchObject({ isNative: false });
    expect(stored.prompts).toContainEqual(expect.objectContaining({ id: 'n1', text: 'kept' }));

    native.reply = undefined;
    nativeCalls.length = 0;
    expect(await send({ action: 'LIST_PROMPTS' }, sidePanel)).toMatchObject({ isNative: true });
    expect(nativeCalls).toMatchObject([{ type: 'save_prompt', id: 'n1', text: 'kept' }, { type: 'list_prompts' }]);
  });

  it('report a favourite the library refuses, and leave it as it was', async () => {
    const { send, stored } = loadBroker({ reply: { status: 'error', error: 'database is locked' } });
    expect((await send({ action: 'TOGGLE_FAVORITE', id: 'p1' }, sidePanel)).success).toBe(false);
    expect(stored.prompts).toEqual([{ id: 'p1' }, { id: 'p2' }]);
  });

  it('cancel out when a favourite is changed twice', async () => {
    const native: { reply?: unknown; error?: string } = { error: offline };
    const { send, nativeCalls } = loadBroker(native);
    for (let i = 0; i < 2; i++) await send({ action: 'TOGGLE_FAVORITE', id: 'p1' }, sidePanel);
    native.error = undefined;
    nativeCalls.length = 0;
    await send({ action: 'LIST_PROMPTS' }, sidePanel);
    expect(nativeCalls).toMatchObject([{ type: 'get_prompt', id: 'p1' }, { type: 'list_prompts' }]);
  });

  it('never replace the browser copy with a search result', async () => {
    const { send, stored } = loadBroker();
    await send({ action: 'LIST_PROMPTS', query: 'nothing matches' }, sidePanel);
    expect(stored.prompts).toEqual([{ id: 'p1' }, { id: 'p2' }]);
  });
});
