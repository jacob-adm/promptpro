import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// The extension fills in a prompt itself while the app cannot be reached: in background.js and, when that
// does not answer either, in the side panel. Both are run here from the real files.
const ID = 'mihcngkohajpobianghmkjpecnmagkin';
type Message = { text: string; clip_queue?: string[]; selection?: string; page_title?: string; page_url?: string; active_domain?: string; variables?: Record<string, string> };

function background() {
  let listener: ((m: unknown, s: unknown, r: (x: unknown) => void) => unknown) | undefined;
  const stub = (path: string): unknown => new Proxy(function () {}, {
    get: (_t, key) => {
      const p = `${path}.${String(key)}`;
      if (p === 'chrome.runtime.id') return ID;
      if (p === 'chrome.runtime.getURL') return (rel: string) => `chrome-extension://${ID}/${rel}`;
      if (p === 'chrome.runtime.lastError') return { message: 'no app' };
      if (p === 'chrome.runtime.onMessage') return { addListener: (f: typeof listener) => { listener = f; } };
      if (p === 'chrome.runtime.sendNativeMessage') return (_h: string, _m: unknown, cb: (r: unknown) => void) => cb(undefined);
      if (p === 'chrome.storage.local.get') return async () => ({});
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
  const sender = { id: ID, url: `chrome-extension://${ID}/sidepanel/sidepanel.html` };
  return (message: Message) => new Promise<{ resolved: string; missingVariables: string[] }>(resolve => {
    listener!({ action: 'RESOLVE_TEMPLATE', ...message }, sender, r => resolve(r as { resolved: string; missingVariables: string[] }));
  });
}

async function panel(text: string, clips: string[], variables = {}, specs: { name: string; raw: string }[] = []) {
  const source = readFileSync('chrome-extension/sidepanel/sidepanel.js', 'utf8');
  const start = source.indexOf('  const QUOTES');
  const end = source.indexOf('  function truncateSnippet', start);
  expect(start > 0 && end > start).toBe(true);
  const context = vm.createContext({
    crypto: globalThis.crypto,
    sendMessageAsync: () => Promise.reject(new Error('no answer')),
    extractVariableSpecs: () => specs,
    chrome: { storage: { local: { get: async () => ({ clip_queue: clips }) } } },
  });
  vm.runInContext(`${source.slice(start, end)}; globalThis.run = resolveTemplateDirect;`, context);
  return (await (context as unknown as { run: (t: string, v: object) => Promise<{ resolved: string }> }).run(text, variables)).resolved;
}

const BODY = "{{date}} [SELECTION] {{selection}} [CLIPBOARD] {{clipboard}} {{clip:0}} {{topic}} [PROMPT:topic] [POPCLIP] {{index}} [PAGETITLE] $& $' \uE0000\uE001";
const variables = { topic: 'T' };

describe('text from outside the prompt stays text in the extension', () => {
  const clipCodes = ['{{clipboard}}', '[CLIPBOARD]', '{{clip:0}}', '[CLIPBOARD(0)]', '{{popclip}}', '[POPCLIP]', '[SPLITLOOP][ITEM][/SPLITLOOP]', '{{#split}}{{item}}{{/split}}'];

  it.each([...clipCodes, '[POPUPITEM=0]', '[PINNEDITEM=0]', '[CLIPBOARDSPLIT="~"][SPLITPIECE=0]'])('background: a clip put in with %s', async code => {
    const r = await background()({ text: `<${code}> {{topic}}`, clip_queue: [BODY], selection: 'SEL', page_title: 'TITLE', variables });
    expect(r.resolved).toBe(`<${BODY}> T`);
    expect(r.missingVariables).toEqual([]);
  });

  it.each(['{{selection}}', '[SELECTION]', '{{page_title}}', '[PAGETITLE]', '{{title}}', '{{url}}', '[URL]', '{{domain}}', '[DOMAIN]'])('background: page text put in with %s', async code => {
    const r = await background()({ text: `<${code}> {{topic}}`, clip_queue: ['PRIVATE CLIP'], selection: BODY, page_title: BODY, page_url: BODY, active_domain: BODY, variables });
    expect(r.resolved).toBe(`<${BODY}> T`);
  });

  it.each([
    ['[PREPENDCLIPBOARD="[SELECTION] "][APPENDCLIPBOARD=" [PAGETITLE]"]{{clipboard}}', 'SEL a-b SEL TITLE'],
    ['[PREPENDCLIPBOARD="{{topic}}: "]{{clipboard}}', 'T: a-b SEL'],
    ['[APPENDCLIPBOARD=" [PROMPT:topic]"]{{clipboard}}', 'a-b SEL T'],
    ['[CLIPBOARDFIND="-" REPLACE="{{topic}}"]{{clipboard}}', 'aTb SEL'],
    ['[CLIPBOARDFIND="-" REPLACE="[INDEX]"][SPLITLOOP][ITEM][/SPLITLOOP]', 'a1b SEL'],
    ['[NEWCLIP="{{topic}}"]{{clip:0}}', 'T'],
    ['[CLIPBOARDFIND="[SELECTION]" REPLACE="X"]{{clipboard}}', 'a-b X'],
    ['[CLIPBOARDFINDCASE="[SELECTION]" REPLACE="X"]{{clipboard}}', 'a-b X'],
    ['{{clip:0 | upper}}', 'A-B SEL'],
  ])('background: the prompt\'s own codes work as before: %s', async (text, want) => {
    const r = await background()({ text, clip_queue: ['a-b SEL'], selection: 'SEL', page_title: 'TITLE', variables });
    expect(r.resolved).toBe(want);
  });

  const ANSWER = `${BODY} {{other}} [PROMPT:other] [PROMPT="other"] $1`;
  const answers = { topic: ANSWER, other: 'O' };

  it.each(['{{topic}}', '[PROMPT:topic]', '[PROMPT="topic"]', '[PROMPTOPTIONS="topic" CHOICES="a|b"]', '{{topic | trim}}'])('background: an answer put in with %s', async code => {
    const r = await background()({ text: `<${code}> {{other}}`, clip_queue: ['CLIP'], selection: 'SEL', page_title: 'TITLE', variables: answers });
    expect(r.resolved).toBe(`<${ANSWER}> O`);
    expect(r.missingVariables).toEqual([]);
  });

  it('background: brackets in an answer can still be filtered', async () => {
    const r = await background()({ text: '{{topic | replace:[x]:y}} {{topic | upper}}', variables: { topic: 'a [x] {b}' } });
    expect(r.resolved).toBe('a y {b} A [X] {B}');
  });

  it('background: the stand-ins for brackets cannot be smuggled in', async () => {
    const r = await background()({ text: '{{topic | trim}} {{clip:0 | trim}} / {{other}}', clip_queue: ['\uFDD6PROMPT:other\uFDD7'], variables: { topic: '\uFDD6PROMPT:other\uFDD7', other: 'SECRET' } });
    expect(r.resolved).toBe('PROMPT:other PROMPT:other / SECRET');
  });

  it.each(['{{topic}}', '[PROMPT:topic]', '[PROMPT="topic"]'])('side panel: an answer put in with %s', async code => {
    const specs = [{ name: 'topic', raw: 'PROMPT="topic"' }, { name: 'other', raw: 'PROMPT="other"' }];
    expect(await panel(`<${code}> {{other}}`, ['CLIP'], answers, specs)).toBe(`<${ANSWER}> O`);
  });

  it('background: a blank left open is reported, one in a clip is not', async () => {
    const r = await background()({ text: '[PREPENDCLIPBOARD="{{topic}}: "]{{clipboard}}', clip_queue: ['{{other}}'] });
    expect(r.missingVariables).toEqual(['topic']);
  });

  it('brackets in a clip can still be searched, split and filtered', async () => {
    const fill = async (text: string, clip: string) => (await background()({ text, clip_queue: [clip] })).resolved;
    expect(await fill('[CLIPBOARDFINDCASE="[ ]" REPLACE="-"]{{clipboard}}', '[ ] milk {x}')).toBe('- milk {x}');
    expect(await fill('[CLIPBOARDFIND="{X}" REPLACE="$1"]{{clipboard}}', 'a {x} b')).toBe('a $1 b');
    expect(await fill('[CLIPBOARDSPLIT="["][SPLITPIECE=1]', 'a[b]')).toBe('b]');
    expect(await fill('[CLIPBOARDFIND="-" REPLACE="{{topic}}"]{{clip:0 | replace:[x]:y}}', 'a [x] - b')).toBe('a y {{topic}} b');
    expect(await fill('[NEWCLIP="a [x] b"]{{clip:0 | replace:[x]:y}}', 'c')).toBe('a y b');
    expect(await fill('{{clip:0 | json}}', '[1]')).toBe('"[1]"');
    expect(await fill('{{clip:0 | unescape}}', '&#91;DATE&#93; &lt;x')).not.toMatch(/\d{4}-/);
    expect(await panel('[CLIPBOARDFIND="[ ]" REPLACE="$1"]{{clipboard}}', ['[ ] milk'])).toBe('$1 milk');
  });

  it.each(clipCodes)('side panel: a clip put in with %s', async code => {
    expect(await panel(`<${code}> {{topic}}`, [BODY], variables)).toBe(`<${BODY}> T`);
  });

  it('side panel: the prompt\'s own codes work as before', async () => {
    expect(await panel('[CLIPBOARDFIND="-" REPLACE="{{topic}}"]{{clipboard}}', ['a-b'], variables)).toBe('aTb');
    expect(await panel('[CLIPBOARDFIND="-" REPLACE="[INDEX]"][SPLITLOOP][ITEM][/SPLITLOOP]', ['a-b'])).toBe('a1b');
  });
});
