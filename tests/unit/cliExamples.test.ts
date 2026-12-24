// The command line examples (examples/cli): run with stand-ins for the promptpro command and the agent.
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const EXAMPLES = resolve('examples/cli');
let dir: string;
const script = (name: string, body: string) => { const file = join(dir, name); writeFileSync(file, `#!/bin/bash\n${body}`); chmodSync(file, 0o755); return file };
const run = (name: string, args: string[], input = '') =>
  spawnSync(join(EXAMPLES, name), args, { input, encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, AGENT: join(dir, 'agent'), DIR: dir } });

beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'cli-examples-')) });
afterEach(() => { rmSync(dir, { recursive: true, force: true }) });

describe('command line examples', () => {
  it('install adds every prompt once and leaves the ones you have alone', () => {
    script('promptpro', `if [ "$1" = list ]; then jq -Rs '{prompts: [split("\\n")[] | select(. != "") | {title: .}]}' "$DIR/titles"\nelse head -1 "$2" >> "$DIR/titles"; fi\n`);
    writeFileSync(join(dir, 'titles'), 'Fix it\n');
    const first = run('install', []);
    const files = readdirSync(join(EXAMPLES, 'prompts'));
    expect(first.stdout.match(/^added/gm)).toHaveLength(files.length - 1);
    expect(first.stdout).toContain('kept   Fix it');
    expect(run('install', []).stdout).not.toContain('added');
    expect(readFileSync(join(dir, 'titles'), 'utf8').trim().split('\n')).toHaveLength(files.length);
  });

  it('bisect names the edit that broke the prompt although the model slips once', () => {
    const text = (v: number) => `Label this\nrule ${v >= 6 ? 'broken' : 'fine'}\n{{clipboard}}`;
    writeFileSync(join(dir, 'history'), JSON.stringify({ versions: [1, 2, 3, 4, 5, 6, 7].map(version => ({ version, text: text(version) })) }));
    writeFileSync(join(dir, 'show'), JSON.stringify({ text: text(8) }));
    script('promptpro', 'cat "$DIR/$1"\n');
    // Right on the good versions, except that case d is always wrong; wrong on the broken ones.
    script('agent', 'text=$(cat)\ncase $text in *broken*|*d) echo wrong ;; *) echo yes ;; esac\n');
    writeFileSync(join(dir, 'tests'), 'a\tyes\nb\tyes\nc\tyes\nd\tyes\n');
    const out = run('bisect', ['label this', join(dir, 'tests')]).stdout;
    expect(out).toContain('version 1   3 of 4 right');
    expect(out).toContain('version 6 broke it\n< rule fine\n> rule broken\n');
  });

  it('watch prints every line and asks the agent only about a new kind of line', () => {
    script('promptpro', 'cat\n');
    script('agent', 'cat >/dev/null; echo asked >> "$DIR/asked"; echo because\n');
    writeFileSync(join(dir, 'old'), '10:00 GET 200 5ms\n');
    const lines = ['11:00 GET 200 7ms', '11:01 WARN pool full, 3 waiting', '11:02 WARN pool full, 9 waiting', '11:03 GET 200 8ms'];
    const out = run('watch', [join(dir, 'old')], `${lines.join('\n')}\n`).stdout;
    for (const line of lines) expect(out).toContain(line);
    expect(out.match(/because/g)).toHaveLength(1);
    expect(readFileSync(join(dir, 'asked'), 'utf8')).toBe('asked\n');
  });

  it('every script says how to use it when a file is missing', () => {
    for (const name of ['bisect', 'watch', 'duel', 'evolve', 'argue']) {
      const result = run(name, []);
      expect([name, result.status, result.stderr.startsWith(`usage: ${name}`)]).toEqual([name, 2, true]);
    }
  });

  it('the README lists every file, warns about running code, and every prompt a script names exists', () => {
    const readme = readFileSync(join(EXAMPLES, 'README.md'), 'utf8');
    const files = readdirSync(EXAMPLES, { withFileTypes: true }).filter(e => e.isFile() && e.name !== 'README.md').map(e => e.name);
    for (const name of files) expect(readme, name).toMatch(new RegExp(`\\(${name.replace('.', '\\.')}\\)|\\./${name}\\b`));
    expect(readme).toMatch(/`duel` runs code that an agent wrote/);
    const titles = readdirSync(join(EXAMPLES, 'prompts')).map(f => readFileSync(join(EXAMPLES, 'prompts', f), 'utf8').split('\n')[0].toLowerCase());
    const text = [readme, ...[...files, 'vscode/tasks.json'].map(f => readFileSync(join(EXAMPLES, f), 'utf8'))].join('\n');
    const named = [...text.matchAll(/(?:promptpro use|\bask) ['"]([^'"$]+)['"]/g)].map(m => m[1].toLowerCase()).filter(n => n !== 'handoff note');
    expect(named.length).toBeGreaterThan(8);
    for (const name of named) expect(titles.some(t => t.includes(name)), name).toBe(true);
  });

  it('the README names the quiz command as PromptPro offers it, with a value for each blank', () => {
    const readme = readFileSync(join(EXAMPLES, 'README.md'), 'utf8');
    const [, name, values] = readme.match(/^\/mcp__promptpro__(\S+) (.+)$/m)!;
    const text = readFileSync(join(EXAMPLES, 'prompts', `${name}.txt`), 'utf8');
    expect(text.split('\n')[0].toLowerCase().replace(/[^a-z0-9]+/g, '-')).toBe(name);
    expect([...text.matchAll(/{{(\w+)}}/g)].map(m => m[1])).toEqual(['function', 'file']);
    expect(values.split(' ')).toHaveLength(2);
  });

  it('the scripts are valid shell', () => {
    for (const name of readdirSync(EXAMPLES).filter(n => !/\.|^prompts$|^vscode$/.test(n))) execFileSync('bash', ['-n', join(EXAMPLES, name)]);
  });
});
