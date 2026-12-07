import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Runs the real chrome-extension/background.js (with the files it loads) against a stand-in `chrome`,
// and checks its secret check on the fixtures the app's detectors use.
function loadBackground() {
  const stub = (): unknown => new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : stub()), apply: () => Promise.resolve(undefined) });
  const context = vm.createContext({ chrome: stub(), console, setTimeout, clearTimeout, URL, navigator: {} });
  (context as { self: unknown }).self = context;
  (context as { importScripts: (...f: string[]) => void }).importScripts = (...files: string[]) => {
    for (const f of files) vm.runInContext(readFileSync(`chrome-extension/${f}`, 'utf8'), context);
  };
  vm.runInContext(readFileSync('chrome-extension/background.js', 'utf8'), context);
  return context as unknown as { isSensitiveClipboard: (t: string) => boolean };
}

const fixtures = JSON.parse(readFileSync('src/shared/secretFixtures.json', 'utf8')) as { secret: string[]; clean: string[] };
const unwrap = (s: string) => s.replace(/<>/g, '');

describe('extension secret check', () => {
  const bg = loadBackground();

  it.each(fixtures.secret.map(unwrap))('catches %#', text => {
    expect(bg.isSensitiveClipboard(text)).toBe(true);
  });

  it.each(fixtures.clean.map(unwrap))('lets clean sample %# through', text => {
    expect(bg.isSensitiveClipboard(text)).toBe(false);
  });

  it('ships the same rules as the app', () => {
    const shipped = readFileSync('chrome-extension/secret-rules.js', 'utf8');
    const json = shipped.slice(shipped.indexOf('{'), shipped.lastIndexOf('}') + 1);
    expect(JSON.parse(json)).toEqual(JSON.parse(readFileSync('src/shared/secretRules.json', 'utf8')));
  });
});
