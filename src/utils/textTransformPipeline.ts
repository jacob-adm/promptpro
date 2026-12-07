/**
 * Text Transformation Pipeline
 * Text clean-up transforms.
 * 100% offline, deterministic, zero-telemetry.
 */

/**
 * Unescapes standard HTML entities.
 */
export function unescapeHtml(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#x2F;/gi, '/');
}

/**
 * Strips HTML tags, preserving logical breaks.
 */
export function stripHtml(text: string): string {
  let s = text.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n');
  s = s.replace(/<[^>]+>/g, '');
  return unescapeHtml(s).trim();
}

/**
 * Converts HTML <table> elements into standardized Markdown tables.
 * Converts HTML to plain text.
 */
export function htmlTableToMarkdown(html: string): string {
  if (!/<table[^>]*>[\s\S]*?<\/table>/i.test(html)) {
    return html;
  }

  const tableRegex = /<table[^>]*>([\s\S]*?)<\/table>/gi;
  return html.replace(tableRegex, (_, tableContent) => {
    const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    const rows: string[][] = [];
    let rowMatch: RegExpExecArray | null;

    while ((rowMatch = rowRegex.exec(tableContent)) !== null) {
      const cellRegex = /<(?:th|td)[^>]*>([\s\S]*?)<\/(?:th|td)>/gi;
      const cells: string[] = [];
      let cellMatch: RegExpExecArray | null;

      while ((cellMatch = cellRegex.exec(rowMatch[1])) !== null) {
        // Strip nested tags, clean up entities, replace internal newlines and unescaped pipes
        const cleanedCell = unescapeHtml(cellMatch[1].replace(/<[^>]+>/g, ''))
          .replace(/\|/g, '\\|')
          .replace(/\r?\n/g, ' ')
          .trim();
        cells.push(cleanedCell);
      }

      if (cells.length > 0) {
        rows.push(cells);
      }
    }

    if (rows.length === 0) return '';

    // Determine max column count
    const maxCols = Math.max(...rows.map(r => r.length));
    if (maxCols === 0) return '';

    // Normalize rows to maxCols
    const normalizedRows = rows.map(r => {
      const copy = [...r];
      while (copy.length < maxCols) {
        copy.push('');
      }
      return copy;
    });

    const header = normalizedRows[0];
    const separator = Array(maxCols).fill('---');
    const body = normalizedRows.slice(1);

    const formatRow = (cols: string[]) => `| ${cols.join(' | ')} |`;

    const lines = [
      formatRow(header),
      formatRow(separator),
      ...body.map(formatRow)
    ];

    return lines.join('\n');
  });
}

/**
 * Extracts all unique URLs (http/https) from text or HTML.
 */
export function extractUrls(text: string): string[] {
  const urlRegex = /https?:\/\/[^\s"'<>)]+/gi;
  const matches = text.match(urlRegex) || [];
  const cleaned = matches.map(u => u.replace(/[.,;:]$/, ''));
  return Array.from(new Set(cleaned));
}

/**
 * Extracts all unique email addresses from text or HTML.
 */
export function extractEmails(text: string): string[] {
  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi;
  const matches = text.match(emailRegex) || [];
  return Array.from(new Set(matches.map(e => e.toLowerCase())));
}

/**
 * Cleans excessive spaces, tabs, and duplicate empty lines.
 */
export function cleanSpaces(text: string): string {
  return text
    .split('\n')
    .map(line => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Capitalizes each word (Title Case).
 */
export function capWords(text: string): string {
  return text.replace(/\b\w/g, c => c.toUpperCase());
}

/**
 * Inverts the character case of the input text.
 */
export function inverseCase(text: string): string {
  return Array.from(text)
    .map(c => {
      if (c === c.toUpperCase() && c !== c.toLowerCase()) return c.toLowerCase();
      if (c === c.toLowerCase() && c !== c.toUpperCase()) return c.toUpperCase();
      return c;
    })
    .join('');
}

/**
 * Removes duplicate lines while preserving order of first appearance.
 */
export function dedupLines(text: string): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of text.split('\n')) {
    if (!seen.has(line)) {
      seen.add(line);
      out.push(line);
    }
  }
  return out.join('\n');
}

/**
 * Sorts lines alphabetically.
 */
export function sortLines(text: string, desc = false): string {
  const lines = text.split('\n');
  lines.sort((a, b) => desc ? b.localeCompare(a) : a.localeCompare(b));
  return lines.join('\n');
}
