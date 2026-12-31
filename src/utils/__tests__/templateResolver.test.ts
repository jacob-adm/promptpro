import { describe, it, expect } from 'vitest';
import { resolveTemplatePreview } from '../templateResolver';

describe('Client-Side Template & ArsClip Token Resolver', () => {
  it('resolves [SELECTION] and [CLIPBOARD] with provided context', () => {
    const res = resolveTemplatePreview('Test [SELECTION] and [CLIPBOARD]', {}, {
      selection: 'SELECTED_CODE',
      clipboard: 'CLIP_DATA'
    });

    expect(res.resolved).toBe('Test SELECTED_CODE and CLIP_DATA');
    expect(res.detectedTokens.some(t => t.tag === '{{selection}}')).toBe(true);
    expect(res.detectedTokens.some(t => t.tag === '{{clipboard}}')).toBe(true);
  });

  it('leaves a huge repeat count as written, so it cannot use up the memory', () => {
    expect(resolveTemplatePreview('a[TAB=600000000]b', {}).resolved).toBe('a[TAB=600000000]b');
    expect(resolveTemplatePreview('[SPACE=1000]', {}).resolved).toHaveLength(1000);
  });

  it('detects and strips [AUTOSUBMIT] and [MIMIC] macro directives', () => {
    const res = resolveTemplatePreview('[AUTOSUBMIT][MIMIC DELAY="25"]Generate response for {{task}}', {
      task: 'deployment'
    });

    expect(res.resolved).toBe('Generate response for deployment');
    expect(res.detectedTokens.some(t => t.tag === '[AUTOSUBMIT]')).toBe(true);
    expect(res.detectedTokens.some(t => t.tag.includes('[MIMIC'))).toBe(true);
  });

  it('evaluates keystroke chords [KEYS="Tab|Space|Enter"]', () => {
    const res = resolveTemplatePreview('[KEYS="Tab|Space|Enter"]Data');
    expect(res.resolved).toBe('\t \nData');
    expect(res.detectedTokens.some(t => t.tag.includes('[KEYS'))).toBe(true);
  });

  it('evaluates page context and sequence tokens ([URL], [DOMAIN], [PAGETITLE], [RANDOM])', () => {
    const res = resolveTemplatePreview('Page: [PAGETITLE] at [URL] on [DOMAIN]. Rand: [RANDOM:10:20]', {}, {
      url: 'https://github.com/trending',
      domain: 'github.com',
      pageTitle: 'Trending Repositories'
    });

    expect(res.resolved).toContain('Page: Trending Repositories');
    expect(res.resolved).toContain('at https://github.com/trending');
    expect(res.resolved).toContain('on github.com');

    const randMatch = /Rand: (\d+)/.exec(res.resolved);
    expect(randMatch).not.toBeNull();
    const val = parseInt(randMatch![1], 10);
    expect(val).toBeGreaterThanOrEqual(10);
    expect(val).toBeLessThanOrEqual(20);
  });

  it('applies client pipe filter transformations (upper, lower, trim, codeblock)', () => {
    const res = resolveTemplatePreview('Code:\n{{code | codeblock:rust}}\nTitle: {{title | upper}}', {
      code: 'fn main() {}',
      title: 'systems doctrine'
    });

    expect(res.resolved).toContain('```rust\nfn main() {}\n```');
    expect(res.resolved).toContain('Title: SYSTEMS DOCTRINE');
  });

  it('evaluates multi-clip queue indexing and sequential [POPCLIP]', () => {
    const res = resolveTemplatePreview('1: [POPCLIP] | 2: {{clip:1}}', {}, {
      clipQueue: ['First Clip', 'Second Clip']
    });

    expect(res.resolved).toBe('1: First Clip | 2: Second Clip');
  });

  it('evaluates case-sensitive and case-insensitive find & replace', () => {
    const res = resolveTemplatePreview('[CLIPBOARDFINDCASE="Bug" REPLACE="Defect"][CLIPBOARD]', {}, {
      clipboard: 'Found Bug and bug in core.'
    });

    expect(res.resolved).toBe('Found Defect and bug in core.');
  });

  it('evaluates repeated keystroke tokens and SELECTALL', () => {
    const res = resolveTemplatePreview('Header[TAB=3][ENTER=2][SELECTALL]Body');
    expect(res.resolved).toBe('Header\t\t\t\n\nBody');
    expect(res.detectedTokens.some(t => t.tag === '[TAB=3]')).toBe(true);
    expect(res.detectedTokens.some(t => t.tag === '[ENTER=2]')).toBe(true);
    expect(res.detectedTokens.some(t => t.tag === '[SELECTALL]')).toBe(true);
  });

  it('executes sandboxed dynamic ArsClip JavaScript transforms', () => {
    const res = resolveTemplatePreview('Result: [JS]return clipboard.toLowerCase() + "!"[/JS]', {}, {
      clipboard: 'HELLO WORLD'
    });
    expect(res.resolved).toBe('Result: hello world!');
    expect(res.detectedTokens.some(t => t.tag === '[JS]...[/JS]')).toBe(true);

    const resMain = resolveTemplatePreview('function main(clipboard) { return ">>> " + clipboard; }', {}, {
      clipboard: 'Item'
    });
    expect(resMain.resolved).toBe('>>> Item');
  });

  it('evaluates TOCLIPBOARD and CLEAR clipboard directives', () => {
    const res = resolveTemplatePreview('[TOCLIPBOARD=1]Active: {{clipboard}}', {}, {
      clipQueue: ['Alpha', 'Beta']
    });
    expect(res.resolved).toBe('Active: Beta');

    const resClear = resolveTemplatePreview('[CLEAR]Active: {{clipboard}}', {}, {
      clipboard: 'Residual'
    });
    expect(resClear.resolved).toBe('Active: ');
  });

  it('evaluates ArsClip clipboard casing transforms and stack operations', () => {
    // Casing transforms
    const resUpper = resolveTemplatePreview('[CLIPBOARDUPPER]{{clipboard}}', {}, { clipboard: 'hello world' });
    expect(resUpper.resolved).toBe('HELLO WORLD');

    const resCapWords = resolveTemplatePreview('[CLIPBOARDCAPWORDS]{{clipboard}}', {}, { clipboard: 'hello world' });
    expect(resCapWords.resolved).toBe('Hello World');

    const resInverse = resolveTemplatePreview('[CLIPBOARDINVERSE]{{clipboard}}', {}, { clipboard: 'Hello World!' });
    expect(resInverse.resolved).toBe('hELLO wORLD!');

    // Stack operations
    const resStack = resolveTemplatePreview('[NEWCLIP="Gamma"][POPFIRST]Active: {{clipboard}}, Next: [POPUPITEM=0]', {}, {
      clipQueue: ['Alpha', 'Beta']
    });
    expect(resStack.resolved).toBe('Active: Gamma, Next: Alpha');
  });

  it('provides standard ArsClip JS runtime helpers in JavaScript sandbox', () => {
    const res = resolveTemplatePreview('[JS]return cleanSpaces("  excess   spaces  ") + " | " + capWords(getCurrentClipboard());[/JS]', {}, {
      clipboard: 'deep system audit'
    });
    expect(res.resolved).toBe('excess spaces | Deep System Audit');
  });

  it('evaluates SELECTLEFT, SELECTRIGHT, and MOVECLIP queue directives', () => {
    const resNav = resolveTemplatePreview('Text[SELECTLEFT=4]Selected[SELECTRIGHT=2]End');
    expect(resNav.resolved).toBe('TextSelectedEnd');
    expect(resNav.detectedTokens.some(t => t.tag === '[SELECTLEFT=4]')).toBe(true);
    expect(resNav.detectedTokens.some(t => t.tag === '[SELECTRIGHT=2]')).toBe(true);

    const resMove = resolveTemplatePreview('[MOVECLIP=0 TO=1]First: [POPUPITEM=0], Second: [POPUPITEM=1]', {}, {
      clipQueue: ['FirstItem', 'SecondItem']
    });
    expect(resMove.resolved).toBe('First: SecondItem, Second: FirstItem');
  });

  it('evaluates custom formatted DATE tokens and PROMPT/PROMPTOPTIONS', () => {
    const resDate = resolveTemplatePreview('Date: [DATE="YYYY/MM/DD"]');
    expect(resDate.resolved).toMatch(/^Date: \d{4}\/\d{2}\/\d{2}$/);

    const resPrompt = resolveTemplatePreview('Greeting: [PROMPT="User Name" DEFAULT="Anonymous"]', {});
    expect(resPrompt.resolved).toBe('Greeting: Anonymous');

    const resPromptFilled = resolveTemplatePreview('Greeting: [PROMPT="User Name" DEFAULT="Anonymous"]', {
      'User Name': 'Ada Lovelace'
    });
    expect(resPromptFilled.resolved).toBe('Greeting: Ada Lovelace');

    const resOpts = resolveTemplatePreview('Level: [PROMPTOPTIONS="Environment" OPTIONS="Development|Staging|Production"]', {});
    expect(resOpts.resolved).toBe('Level: Development');
  });

  it('evaluates ArsClip clipboard split and prepend/append directives', () => {
    // 1. Split & Piece
    const resSplit = resolveTemplatePreview(
      '[CLIPBOARDSPLIT SEPARATOR=","]Col1: [SPLITPIECE=0], Col2: [SPLITPIECE=1], Col3: [SPLITPIECE=2]',
      {},
      { clipboard: 'Alpha,Beta,Gamma' }
    );
    expect(resSplit.resolved).toBe('Col1: Alpha, Col2: Beta, Col3: Gamma');

    // 2. Prepend & Append
    const resPreAppend = resolveTemplatePreview(
      '[PREPENDCLIPBOARD="Header: "][APPENDCLIPBOARD=" - Footer"][CLIPBOARD]',
      {},
      { clipboard: 'Body' }
    );
    expect(resPreAppend.resolved).toBe('Header: Body - Footer');

    // 3. Clear Removed
    const resClearRm = resolveTemplatePreview('[CLEARREMOVED]Done');
    expect(resClearRm.resolved).toBe('Done');
    expect(resClearRm.detectedTokens.some(t => t.tag === '[CLEARREMOVED]')).toBe(true);
  });

  it('evaluates extended pipeline filters: html_table_to_markdown, extract_urls, extract_emails, split', () => {
    // 1. HTML table to markdown
    const tableHtml = '<table><tr><th>Name</th><th>Role</th></tr><tr><td>Alice</td><td>Admin</td></tr></table>';
    const resTable = resolveTemplatePreview('{{table | html_table_to_markdown}}', { table: tableHtml });
    expect(resTable.resolved).toContain('| Name | Role |');
    expect(resTable.resolved).toContain('| --- | --- |');
    expect(resTable.resolved).toContain('| Alice | Admin |');

    // 2. Extract URLs
    const textWithUrls = 'Links: https://example.com and https://promptpro.app';
    const resUrls = resolveTemplatePreview('{{text | extract_urls}}', { text: textWithUrls });
    expect(resUrls.resolved).toBe('https://example.com\nhttps://promptpro.app');

    // 3. Extract Emails
    const textWithEmails = 'Contact: test@example.com';
    const resEmails = resolveTemplatePreview('{{text | extract_emails}}', { text: textWithEmails });
    expect(resEmails.resolved).toBe('test@example.com');

    // 4. Split filter
    const csv = 'One,Two,Three';
    const resSplit = resolveTemplatePreview('{{val | split:,:1}}', { val: csv });
    expect(resSplit.resolved).toBe('Two');
  });

  it('evaluates escape sequences in find & replace (\\n, \\t, \\r, \\uXXXX) and CLIPBOARDTRIM alias', () => {
    const res = resolveTemplatePreview(
      '[CLIPBOARDFIND="\\n\\n" REPLACE="\\n"][CLIPBOARDFIND="\\t" REPLACE=" "][CLIPBOARDTRIM]{{clipboard}}',
      {},
      { clipboard: '  first line\n\nsecond line\twith tab  ' }
    );
    expect(res.resolved).toBe('first line\nsecond line with tab');

    const resCase = resolveTemplatePreview(
      '[CLIPBOARDFINDCASE="\\u0041" REPLACE="alpha"][CLIPBOARD]',
      {},
      { clipboard: 'A and a' }
    );
    expect(resCase.resolved).toBe('alpha and a');
  });
});

