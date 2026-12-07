import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Loads the real chrome-extension/background.js against a stand-in `chrome` and drives its message
// broker with the three kinds of sender Chrome reports: the side panel, the picker frame and a page's
// content script.
const ID = 'mihcngkohajpobianghmkjpecnmagkin';
const BASE = `chrome-extension://${ID}/`;

function loadBroker() {
  let listener: ((m: unknown, s: unknown, r: (x: unknown) => void) => unknown) | undefined;
  const nativeCalls: unknown[] = [];
  const stub = (path: string): unknown => new Proxy(function () {}, {
    get: (_t, key) => {
      const p = `${path}.${String(key)}`;
      if (p === 'chrome.runtime.id') return ID;
      if (p === 'chrome.runtime.getURL') return (rel: string) => BASE + rel;
      if (p === 'chrome.runtime.lastError') return undefined;
      if (p === 'chrome.runtime.onMessage') return { addListener: (f: typeof listener) => { listener = f; } };
      if (p === 'chrome.runtime.sendNativeMessage') {
        return (_host: string, msg: unknown, cb: (r: unknown) => void) => { nativeCalls.push(msg); cb({ status: 'ok', data: [] }); };
      }
      if (p === 'chrome.storage.local.get') return async () => ({});
      if (key === 'then') return undefined;
      return stub(p);
    },
    apply: () => Promise.resolve(undefined),
  });
  const context = vm.createContext({ chrome: stub('chrome'), console, setTimeout, clearTimeout, URL, navigator: {} });
  (context as { self: unknown }).self = context;
  (context as { importScripts: (...f: string[]) => void }).importScripts = (...files: string[]) => {
    for (const f of files) vm.runInContext(readFileSync(`chrome-extension/${f}`, 'utf8'), context);
  };
  vm.runInContext(readFileSync('chrome-extension/background.js', 'utf8'), context);
  const send = (message: object, sender: object) => new Promise<{ success?: boolean }>(resolve => {
    listener!(message, sender, r => resolve(r as { success?: boolean }));
  });
  return { send, nativeCalls };
}

const sidePanel = { id: ID, url: `${BASE}sidepanel/sidepanel.html` };
const picker = { id: ID, url: `${BASE}picker/picker.html`, tab: { id: 7, url: 'https://github.com/x' } };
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
    expect((await send({ action: 'LIST_PROMPTS' }, picker)).success).toBe(true);
    expect((await send({ action: 'DELETE_PROMPT', id: 'p1' }, sidePanel)).success).toBe(true);
  });
});
