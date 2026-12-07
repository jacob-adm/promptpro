import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Runs the real chrome-extension/hidden-chars.js, the same file the picker and side panel load.
const context = vm.createContext({});
vm.runInContext(readFileSync('chrome-extension/hidden-chars.js', 'utf8'), context);
const H = (context as { PromptProHidden: {
  find: (t: string) => { code: string }[];
  strip: (t: string) => string;
  mark: (t: string) => string;
  confirmInsert: (t: string, ask: (n: number, marked: string, site: string) => Promise<string>, site?: string, store?: Store) => Promise<string | null>;
  askInPage: (d: Document) => (n: number, marked: string, site: string) => Promise<string>;
  stripSites: (store: Store) => Promise<string[]>;
  setStripSite: (site: string, on: boolean, store: Store) => Promise<string[]>;
} }).PromptProHidden;

// In-memory stand-in for chrome.storage.local, with the same get/set shape.
interface Store { get(key: string): Promise<Record<string, unknown>>; set(items: Record<string, unknown>): Promise<void> }
const memoryStore = (): Store => {
  const data: Record<string, unknown> = {};
  return { get: async key => ({ [key]: data[key] }), set: async items => { Object.assign(data, items); } };
};

// A zero-width space, then the tag-character spelling of "AB".
const SMUGGLED = 'Summarise\u200B this.\u{E0041}\u{E0042}';

describe('hidden characters', () => {
  it('finds zero-width, bidi, tag and variation-selector-supplement characters', () => {
    expect(H.find(SMUGGLED).map(f => f.code)).toEqual(['U+200B', 'U+E0041', 'U+E0042']);
    expect(H.find('a\u202Eb\uFEFFc\u{E0100}').map(f => f.code)).toEqual(['U+202E', 'U+FEFF', 'U+E0100']);
  });

  it('marks them visibly and strips them', () => {
    expect(H.mark(SMUGGLED)).toBe('Summarise⟦U+200B⟧ this.⟦U+E0041⟧⟦U+E0042⟧');
    expect(H.strip(SMUGGLED)).toBe('Summarise this.');
  });

  it('leaves emoji that need a joiner or a flag tag run alone', () => {
    const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
    const england = '\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}';
    expect(H.find(`Team ${family} from ${england}`)).toEqual([]);
    expect(H.find(`${england}\u{E0041}`).map(f => f.code)).toEqual(['U+E0041']);
  });

  it('asks before inserting and does what the person chose', async () => {
    const seen: [number, string][] = [];
    const ask = (choice: string) => async (n: number, marked: string) => { seen.push([n, marked]); return choice; };
    expect(await H.confirmInsert(SMUGGLED, ask('strip'))).toBe('Summarise this.');
    expect(await H.confirmInsert(SMUGGLED, ask('asis'))).toBe(SMUGGLED);
    expect(await H.confirmInsert(SMUGGLED, ask('cancel'))).toBeNull();
    expect(seen[0]).toEqual([3, 'Summarise⟦U+200B⟧ this.⟦U+E0041⟧⟦U+E0042⟧']);
  });

  it('inserts plain text without asking', async () => {
    let asked = false;
    expect(await H.confirmInsert('Plain text', async () => { asked = true; return 'cancel'; })).toBe('Plain text');
    expect(asked).toBe(false);
  });

  it('shows the marked text in a dialog and answers with the button pressed', async () => {
    for (const choice of ['strip', 'asis', 'cancel']) {
      const pending = H.confirmInsert(SMUGGLED, H.askInPage(document));
      const dialog = document.querySelector('[role=alertdialog]')!;
      expect(dialog.querySelector('strong')!.textContent).toBe('3 hidden characters in this text');
      expect(dialog.querySelector('pre')!.textContent).toBe('Summarise⟦U+200B⟧ this.⟦U+E0041⟧⟦U+E0042⟧');
      (dialog.querySelector(`button[data-choice=${choice}]`) as HTMLButtonElement).click();
      const result = await pending;
      expect(result).toBe(choice === 'strip' ? 'Summarise this.' : choice === 'asis' ? SMUGGLED : null);
      expect(document.querySelector('[role=alertdialog]')).toBeNull();
    }
  });

  it('cancels on Escape', async () => {
    const pending = H.confirmInsert(SMUGGLED, H.askInPage(document));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(await pending).toBeNull();
    expect(document.querySelector('[role=alertdialog]')).toBeNull();
  });

  it('remembers Always strip per site and stops asking only on that site', async () => {
    const store = memoryStore();
    const pending = H.confirmInsert(SMUGGLED, H.askInPage(document), 'chat.example', store);
    const dialog = await vi.waitFor(() => {
      const d = document.querySelector('[role=alertdialog]');
      if (!d) throw new Error('no dialog yet');
      return d;
    }); // after the site list is read
    (dialog.querySelector('input[type=checkbox]') as HTMLInputElement).click();
    (dialog.querySelector('button[data-choice=strip]') as HTMLButtonElement).click();
    expect(await pending).toBe('Summarise this.');
    expect(await H.stripSites(store)).toEqual(['chat.example']);

    let asked = 0;
    const ask = async () => { asked++; return 'cancel'; };
    expect(await H.confirmInsert(SMUGGLED, ask, 'chat.example', store)).toBe('Summarise this.');
    expect(asked).toBe(0);
    expect(await H.confirmInsert(SMUGGLED, ask, 'other.example', store)).toBeNull();
    expect(asked).toBe(1);

    expect(await H.setStripSite('chat.example', false, store)).toEqual([]);
    expect(await H.confirmInsert(SMUGGLED, ask, 'chat.example', store)).toBeNull();
    expect(asked).toBe(2);
  });

  it('offers Always strip only when there is a site to remember', async () => {
    const pending = H.confirmInsert(SMUGGLED, H.askInPage(document), '', memoryStore());
    expect(document.querySelector('[role=alertdialog] input[type=checkbox]')).toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(await pending).toBeNull();
  });
});
