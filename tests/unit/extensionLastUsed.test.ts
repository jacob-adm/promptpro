import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// The real chrome-extension/background.js, with browser storage in memory and the PromptPro app out of reach.
type Fn = (...a: unknown[]) => unknown;
function loadBackground() {
  const stub = (): unknown => new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : stub()), apply: () => Promise.resolve(undefined) });
  const store: Record<string, unknown> = {};
  let lastError: { message: string } | undefined;
  let installed: Fn | undefined;
  const local = {
    get: async (keys?: string | string[]) =>
      structuredClone(Object.fromEntries((keys === undefined ? Object.keys(store) : [keys].flat()).filter(k => k in store).map(k => [k, store[k]]))),
    set: async (items: Record<string, unknown>) => { Object.assign(store, structuredClone(items)); },
  };
  const runtime = new Proxy({}, {
    get: (_t, k) => {
      if (k === 'onInstalled') return { addListener: (f: Fn) => { installed = f; } };
      if (k === 'lastError') return lastError;
      if (k === 'sendNativeMessage') return (_host: string, _msg: unknown, reply: Fn) => {
        lastError = { message: 'Specified native messaging host not found.' };
        reply(undefined);
        lastError = undefined;
      };
      return stub();
    },
  });
  const storage = new Proxy({}, { get: (_t, k) => (k === 'local' ? local : stub()) });
  const chrome = new Proxy({}, { get: (_t, k) => (k === 'runtime' ? runtime : k === 'storage' ? storage : stub()) });
  const context = vm.createContext({ chrome, console, setTimeout, clearTimeout, URL, navigator: {}, crypto, structuredClone });
  (context as { self: unknown }).self = context;
  (context as { importScripts: (...f: string[]) => void }).importScripts = (...files: string[]) => {
    for (const f of files) vm.runInContext(readFileSync(`chrome-extension/${f}`, 'utf8'), context);
  };
  vm.runInContext(readFileSync('chrome-extension/background.js', 'utf8'), context);
  const savePrompt = (context as unknown as { savePrompt: Fn }).savePrompt;
  return { store, install: () => installed!({ reason: 'install' }), savePrompt };
}

type Prompt = { id: string; text: string; last_used?: string | null };

describe('the extension says a prompt was used only when it was', () => {
  let bg: ReturnType<typeof loadBackground>;
  beforeEach(() => { bg = loadBackground(); });

  it('lists its starter prompts as never used', async () => {
    await bg.install();
    const prompts = bg.store.prompts as Prompt[];
    expect(prompts.length).toBeGreaterThan(0);
    for (const p of prompts) expect(p.last_used ?? null, p.id).toBeNull();
  });

  it('keeps the last-used time when a prompt is edited without the app', async () => {
    const used = '2026-01-05T10:00:00.000Z';
    bg.store.prompts = [{ id: 'a', text: 'Old text', category: 'Writing', is_favorite: false, variables: [], last_used: used }];
    await bg.savePrompt({ type: 'save_prompt', id: 'a', text: 'New text', category: 'Writing' });
    const saved = (bg.store.prompts as Prompt[]).find(p => p.id === 'a')!;
    expect(saved.text).toBe('New text');
    expect(saved.last_used).toBe(used);
  });

  it('saves a new prompt without the app as never used', async () => {
    bg.store.prompts = [];
    await bg.savePrompt({ type: 'save_prompt', id: 'b', text: 'Brand new', category: 'General' });
    const saved = (bg.store.prompts as Prompt[]).find(p => p.id === 'b')!;
    expect(saved.text).toBe('Brand new');
    expect(saved.last_used ?? null).toBeNull();
  });
});
