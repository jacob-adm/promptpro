import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const { name, text } = vm.runInNewContext(`${readFileSync('chrome-extension/export-file.js', 'utf8')}; PromptProExport`);
const at = new Date('2026-12-25T18:30:00.000Z');
const file = (prompts: unknown[]) => JSON.parse(text(prompts, at));

describe('the export file of the prompts kept in the browser', () => {
  it('has exactly the fields of the example in the manual', () => {
    const manual = readFileSync('docs/manual/export-and-import.md', 'utf8').split('```json')[1].split('```')[0];
    const example = JSON.parse(manual);
    const made = file([{ id: 'a', text: 'Hello', category: 'Writing', variables: ['x'] }]);
    expect(Object.keys(made)).toEqual(Object.keys(example));
    expect(Object.keys(made.prompts[0])).toEqual(Object.keys(example.prompts[0]));
    expect([made.format, made.version]).toEqual([example.format, example.version]);
  });

  it('keeps what the browser knows about a prompt', () => {
    const p = {
      id: 'a', user_id: 'local', text: 'Two\nlines', category: 'Writing', context_id: 'work', is_favorite: true,
      created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-02T00:00:00Z', last_used: '2026-01-03T00:00:00Z',
    };
    expect(file([p]).prompts).toEqual([p]);
  });

  it('gives a prompt with no known edit a date that no import takes for a later edit', () => {
    const [p] = file([{ id: 'a', text: 'Hello', category: 'Writing' }]).prompts;
    expect([p.created_at, p.updated_at]).toEqual(['2000-01-01T12:00:00.000Z', '2000-01-01T12:00:00.000Z']);
  });

  it('is named by the local date', () => {
    expect(name(new Date(2026, 0, 5))).toBe('promptpro-export-2026-01-05.json');
  });
});
