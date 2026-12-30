import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// The real chrome-extension/background.js, with browser storage in memory and the PromptPro app out of reach.
type Fn = (...a: unknown[]) => unknown;
function loadBackground(helper?: (msg: { type: string; id?: string }) => unknown) {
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
      if (k === 'sendNativeMessage') return (_host: string, msg: { type: string; id?: string }, reply: Fn) => {
        if (helper) { reply(helper(msg)); return; }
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
  const { savePrompt, sendWaitingChanges, changeLibrary } = context as unknown as Record<string, Fn>;
  return { sendWaitingChanges, changeLibrary, store, install: () => installed!({ reason: 'install' }), savePrompt };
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

describe('the extension dates the prompts it keeps, for its export', () => {
  type Dated = Prompt & { created_at?: string; updated_at?: string };
  const kept = (bg: ReturnType<typeof loadBackground>, id: string) => (bg.store.prompts as Dated[]).find(p => p.id === id)!;

  it('moves only the edited date when a prompt is edited without the app', async () => {
    const bg = loadBackground();
    const old = '2026-01-05T10:00:00.000Z';
    bg.store.prompts = [{ id: 'a', text: 'Old', category: 'Writing', created_at: old, updated_at: old }];
    await bg.savePrompt({ type: 'save_prompt', id: 'a', text: 'New', category: 'Writing' });
    expect(kept(bg, 'a').created_at).toBe(old);
    expect(kept(bg, 'a').updated_at! > old).toBe(true);
  });
});

describe('a favourite reaches the library as the wanted value', () => {
  // A library with one prompt, whose helper can only flip the favourite, and can be away.
  function connect(is_favorite: boolean) {
    const library = { id: 'a', text: 'Old', category: 'Writing', is_favorite };
    const state = { away: [] as string[] };
    const bg = loadBackground(msg => {
      if (state.away.includes(msg.type)) throw new Error('gone');
      if (msg.type === 'save_prompt') library.text = 'New';
      if (msg.type === 'toggle_favorite') library.is_favorite = !library.is_favorite;
      return { status: 'ok', data: { ...library } };
    });
    return { bg, library, state };
  }
  const star = (is_favorite?: boolean) => ({ type: 'toggle_favorite', id: 'a', ...(is_favorite !== undefined && { is_favorite }) });

  // The last two are what 1.1.19 kept: no wanted value, so the browser's copy tells.
  it.each([[false, star(true)], [true, star(true)], [false, star()], [true, star()]])('library %s, waiting %j', async (before, waiting) => {
    const { bg, library } = connect(before);
    bg.store.prompts = [{ id: 'a', text: 'Mine', is_favorite: true }];
    bg.store.waitingChanges = [waiting];
    expect(await bg.sendWaitingChanges()).toBe(true);
    expect(library.is_favorite).toBe(true);
    expect(bg.store.waitingChanges).toEqual([]);
  });

  // The text reaches the app and the favourite does not; then the person may click the star, which still shows off.
  it.each(['no click', 'a click while away', 'a click once back'])('after the app went away mid-save: %s', async what => {
    const { bg, library, state } = connect(false);
    bg.store.prompts = [{ ...library }];
    state.away = ['toggle_favorite'];
    await bg.savePrompt({ type: 'save_prompt', id: 'a', text: 'New', category: 'Writing' }, { is_favorite: true });
    expect(library).toMatchObject({ text: 'New', is_favorite: false });
    if (what === 'a click while away') await bg.changeLibrary(star(true));
    state.away = [];
    if (what === 'a click once back') await bg.changeLibrary(star(true));
    expect(await bg.sendWaitingChanges()).toBe(true);
    expect(library.is_favorite).toBe(true);
  });
});
