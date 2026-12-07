import { describe, it, expect } from 'vitest';
import {
  htmlTableToMarkdown,
  extractUrls,
  extractEmails,
  cleanSpaces,
  stripHtml,
  capWords,
  inverseCase,
  dedupLines,
  sortLines,
  unescapeHtml
} from '../textTransformPipeline';

describe('textTransformPipeline', () => {
  describe('htmlTableToMarkdown', () => {
    it('converts basic HTML table to Markdown table', () => {
      const html = `
        <table>
          <thead>
            <tr><th>Header 1</th><th>Header 2</th></tr>
          </thead>
          <tbody>
            <tr><td>Val 1</td><td>Val 2</td></tr>
            <tr><td>Val 3</td><td>Val 4</td></tr>
          </tbody>
        </table>
      `;
      const md = htmlTableToMarkdown(html);
      expect(md).toContain('| Header 1 | Header 2 |');
      expect(md).toContain('| --- | --- |');
      expect(md).toContain('| Val 1 | Val 2 |');
      expect(md).toContain('| Val 3 | Val 4 |');
    });

    it('handles tables with unescaped entities and internal pipes', () => {
      const html = '<table><tr><td>A &amp; B</td><td>Pipe | Test</td></tr><tr><td>1</td><td>2</td></tr></table>';
      const md = htmlTableToMarkdown(html);
      expect(md).toContain('| A & B | Pipe \\| Test |');
    });

    it('returns unmodified text if no table tag is present', () => {
      const text = 'Just regular text with no tables.';
      expect(htmlTableToMarkdown(text)).toBe(text);
    });
  });

  describe('extractUrls', () => {
    it('extracts unique valid URLs and strips trailing punctuation', () => {
      const text = 'Check out https://github.com/promptpro, and http://localhost:1420/test. Also https://github.com/promptpro.';
      const urls = extractUrls(text);
      expect(urls).toEqual(['https://github.com/promptpro', 'http://localhost:1420/test']);
    });
  });

  describe('extractEmails', () => {
    it('extracts unique lowercase email addresses', () => {
      const text = 'Contact Alice@Example.com or bob.dev+test@corp.net. Duplicate: alice@example.com';
      const emails = extractEmails(text);
      expect(emails).toEqual(['alice@example.com', 'bob.dev+test@corp.net']);
    });
  });

  describe('cleanSpaces', () => {
    it('collapses multiple horizontal spaces and excessive blank lines', () => {
      const text = 'Hello    world!   \n\n\n\nNew    paragraph.';
      expect(cleanSpaces(text)).toBe('Hello world!\n\nNew paragraph.');
    });
  });

  describe('stripHtml', () => {
    it('strips HTML tags and decodes entities', () => {
      const text = '<p>Hello <b>World</b>&nbsp;&amp;&nbsp;&lt;Antigravity&gt;!</p>';
      expect(stripHtml(text)).toBe('Hello World & <Antigravity>!');
    });
  });

  describe('case transforms', () => {
    it('converts to title case with capWords', () => {
      expect(capWords('hello arsclip promptpro')).toBe('Hello Arsclip Promptpro');
    });

    it('inverts character case', () => {
      expect(inverseCase('Hello World 123')).toBe('hELLO wORLD 123');
    });
  });

  describe('dedupLines and sortLines', () => {
    it('removes duplicate lines', () => {
      const text = 'apple\nbanana\napple\norange\nbanana';
      expect(dedupLines(text)).toBe('apple\nbanana\norange');
    });

    it('sorts lines ascending and descending', () => {
      const text = 'orange\napple\nbanana';
      expect(sortLines(text)).toBe('apple\nbanana\norange');
      expect(sortLines(text, true)).toBe('orange\nbanana\napple');
    });
  });

  describe('unescapeHtml', () => {
    it('decodes HTML entities to characters', () => {
      const text = '&lt;div class=&quot;test&quot;&gt;Tom &amp; Jerry &#39;Special&#39;&lt;/div&gt;';
      expect(unescapeHtml(text)).toBe('<div class="test">Tom & Jerry \'Special\'</div>');
    });
  });
});
