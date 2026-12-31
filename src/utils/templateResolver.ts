import {
  htmlTableToMarkdown,
  extractUrls,
  extractEmails,
  cleanSpaces,
  stripHtml,
  capWords,
  inverseCase,
  dedupLines,
  sortLines
} from './textTransformPipeline';

export function unescapeMacroArg(str: string): string {
  if (!str) return '';
  return str
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\\\/g, '\\');
}


export interface TokenDetection {
  tag: string;
  category: 'variable' | 'macro' | 'keystroke' | 'filter' | 'security';
  description: string;
}

export interface ResolutionResult {
  resolved: string;
  detectedTokens: TokenDetection[];
  variables: string[];
}

export function resolveTemplatePreview(
  template: string,
  variables: Record<string, string> = {},
  options: {
    selection?: string;
    clipboard?: string;
    clipQueue?: string[];
    domain?: string;
    url?: string;
    pageTitle?: string;
  } = {}
): ResolutionResult {
  const selection = options.selection ?? 'const data = await fetchUsers();';
  let clipboard = options.clipboard ?? (options.clipQueue?.[0] ?? 'Active system clipboard payload');
  const clipQueue = options.clipQueue ?? [clipboard];
  const domain = options.domain ?? 'promptpro.local';
  const url = options.url ?? 'https://chatgpt.com/';
  const pageTitle = options.pageTitle ?? 'ChatGPT - Advanced Reasoning';

  const detected: TokenDetection[] = [];
  const foundVars = new Set<string>();

  let text = template || '';

  // 1. Detect and replace Macro & Control flags
  if (text.includes('[AUTOSUBMIT]')) {
    detected.push({ tag: '[AUTOSUBMIT]', category: 'macro', description: 'Automatically triggers LLM submit button on injection' });
    text = text.replace(/\[AUTOSUBMIT\]/g, '');
  }
  if (text.includes('[CLIPBOARDONLY]')) {
    detected.push({ tag: '[CLIPBOARDONLY]', category: 'security', description: 'Restricts output to clipboard without DOM insertion' });
    text = text.replace(/\[CLIPBOARDONLY\]/g, '');
  }
  if (text.includes('[DISABLEMONITORING]')) {
    detected.push({ tag: '[DISABLEMONITORING]', category: 'security', description: 'Temporarily suspends clipboard history recording' });
    text = text.replace(/\[DISABLEMONITORING\]/g, '');
  }
  if (text.includes('[ENDOFMACRO]')) {
    text = text.replace(/\[ENDOFMACRO\]/g, '');
  }

  // 2. Typing Cadence & Mimic
  const mimicMatch = /\[MIMIC(?:\s+DELAY="?(\d+)"?)?\]/g.exec(text);
  if (mimicMatch) {
    const delay = mimicMatch[1] ?? '20';
    detected.push({ tag: `[MIMIC DELAY="${delay}"]`, category: 'keystroke', description: `Emulates human typing at ${delay}ms per character` });
    text = text.replace(/\[MIMIC(?:\s+DELAY="?\d+"?)?\]/g, '');
  }

  // 3. Keystroke Chords & Repeatable Navigation
  text = text.replace(/\[(TAB|ENTER|SPACE|BACK|DELETE|LEFT|RIGHT|UP|DOWN|HOME|END)=(\d+)\]/gi, (code, key, countStr) => {
    const count = parseInt(countStr, 10);
    // The app refuses such a prompt; here the code stays as written.
    if (count > 1000) return code;
    const uKey = key.toUpperCase();
    detected.push({ tag: `[${uKey}=${count}]`, category: 'keystroke', description: `Repeat ${uKey} ${count} times` });
    const ch = uKey === 'TAB' ? '\t'
      : uKey === 'ENTER' ? '\n'
      : uKey === 'SPACE' ? ' '
      : uKey === 'BACK' ? '\b'
      : uKey === 'DELETE' ? '\x7f'
      : '';
    return ch.repeat(count);
  });

  if (text.includes('[SELECTALL]')) {
    detected.push({ tag: '[SELECTALL]', category: 'keystroke', description: 'Simulates Select All (Cmd+A / Ctrl+A) in target editor' });
    text = text.replace(/\[SELECTALL\]/gi, '');
  }
  text = text.replace(/\[SELECTLEFT(?:[:=](\d+))?\]/gi, (_, c) => {
    const count = parseInt(c || '1', 10);
    detected.push({ tag: `[SELECTLEFT=${count}]`, category: 'keystroke', description: `Select Left ${count} times (Shift+Left)` });
    return '';
  });
  text = text.replace(/\[SELECTRIGHT(?:[:=](\d+))?\]/gi, (_, c) => {
    const count = parseInt(c || '1', 10);
    detected.push({ tag: `[SELECTRIGHT=${count}]`, category: 'keystroke', description: `Select Right ${count} times (Shift+Right)` });
    return '';
  });
  text = text.replace(/\[(HOME|END|INSERT|LEFT|RIGHT|UP|DOWN|CUT|COPY|PASTE|PASTEDEFAULT|CANCELJAVASCRIPT|SELECTLEFT|SELECTRIGHT)\]/gi, '');

  if (/\[KEYS="[^"]+"\]/i.test(text)) {
    detected.push({ tag: '[KEYS="..."]', category: 'keystroke', description: 'Keystroke navigation chord (Tab, Enter, Space)' });
    text = text.replace(/\[KEYS="([^"]+)"\]/gi, (_, chord) => {
      return chord.split('|').map((k: string) => {
        const lower = k.trim().toLowerCase();
        if (lower === 'tab') return '\t';
        if (lower === 'space') return ' ';
        if (lower === 'enter') return '\n';
        if (lower === 'back') return '\b';
        return k;
      }).join('');
    });
  }
  text = text.replace(/\[TAB\]/gi, '\t').replace(/\[SPACE\]/gi, ' ').replace(/\[ENTER\]/gi, '\n').replace(/\[DEL\]/gi, '\x7f');

  // 3.5 Dynamic JavaScript script blocks with exposed standard runtime helpers
  const jsHelpers = {
    getCurrentClipboard: () => clipboard,
    setClipboard: (val: string) => { clipboard = String(val); },
    getPopupClip: (idx: number) => clipQueue[idx] ?? '',
    getPopupClipCount: () => clipQueue.length,
    saveToPopupClips: (val: string) => { clipQueue.unshift(String(val)); },
    deletePopupClip: (idx: number) => { if (idx >= 0 && idx < clipQueue.length) clipQueue.splice(idx, 1); },
    movePopupClip: (from: number, to: number) => {
      if (from >= 0 && from < clipQueue.length && to >= 0 && to < clipQueue.length) {
        const [item] = clipQueue.splice(from, 1);
        clipQueue.splice(to, 0, item);
      }
    },
    manuallyExecuteMacro: (macroStr: string) => resolveTemplatePreview(macroStr, variables, options).resolved,
    cleanSpaces: (val: string) => (val || '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim(),
    stripHtml: (val: string) => (val || '').replace(/<[^>]+>/g, ''),
    capWords: (val: string) => (val || '').replace(/\b\w/g, c => c.toUpperCase()),
    inverseCase: (val: string) => Array.from(val || '').map(c => c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase()).join(''),
    writeDebug: (msg: string) => { console.log('[PromptPro JS debug]:', msg); },
    showDebug: (msg: string) => { console.log('[PromptPro JS info]:', msg); }
  };

  const jsPrelude = 'const { getCurrentClipboard, setClipboard, getPopupClip, getPopupClipCount, saveToPopupClips, deletePopupClip, movePopupClip, manuallyExecuteMacro, cleanSpaces, stripHtml, capWords, inverseCase, writeDebug, showDebug } = helpers;\n';

  const jsBlockRegex = /\[(?:JS|SCRIPT)\]([\s\S]*?)\[\/(?:JS|SCRIPT)\]/gi;
  text = text.replace(jsBlockRegex, (_, scriptBody) => {
    detected.push({ tag: '[JS]...[/JS]', category: 'macro', description: 'JavaScript transform' });
    try {
      const fn = new Function('clipboard', 'selection', 'variables', 'context', 'helpers', jsPrelude + scriptBody);
      const res = fn(clipboard, selection, variables, { domain, url, pageTitle, clipQueue }, jsHelpers);
      return res !== undefined && res !== null ? String(res) : '';
    } catch (err) {
      return `/* Script Error: ${(err as Error).message} */`;
    }
  });

  if (text.trim().startsWith('function main(')) {
    detected.push({ tag: 'function main()', category: 'macro', description: 'JavaScript main() entry point' });
    try {
      const wrapped = `${jsPrelude}${text}; return main(clipboard);`;
      const fn = new Function('clipboard', 'selection', 'variables', 'context', 'helpers', wrapped);
      const res = fn(clipboard, selection, variables, { domain, url, pageTitle, clipQueue }, jsHelpers);
      text = res !== undefined && res !== null ? String(res) : text;
    } catch (err) {
      text = `/* JS main() Error: ${(err as Error).message} */`;
    }
  }

  // [NEWCLIP="..."] - inserts a new item into queue
  text = text.replace(/\[NEWCLIP="([^"]*)"\]/gi, (_, clipText) => {
    detected.push({ tag: '[NEWCLIP]', category: 'macro', description: 'Inserts new volatile clip into queue' });
    clipQueue.unshift(clipText);
    return '';
  });

  // [PUSHCLIPBOARD] - pushes active clipboard to top of queue
  if (text.includes('[PUSHCLIPBOARD]')) {
    detected.push({ tag: '[PUSHCLIPBOARD]', category: 'macro', description: 'Pushes active clipboard to top of queue stack' });
    clipQueue.unshift(clipboard);
    text = text.replace(/\[PUSHCLIPBOARD\]/gi, '');
  }

  // [POPFIRST] - sets clipboard to first item in queue
  if (text.includes('[POPFIRST]')) {
    detected.push({ tag: '[POPFIRST]', category: 'macro', description: 'Pops first item from queue into clipboard' });
    if (clipQueue.length > 0) {
      clipboard = clipQueue.shift() || '';
    }
    text = text.replace(/\[POPFIRST\]/gi, '');
  }

  // [POPLAST] - sets clipboard to last item in queue
  if (text.includes('[POPLAST]')) {
    detected.push({ tag: '[POPLAST]', category: 'macro', description: 'Pops last item from queue stack into clipboard' });
    if (clipQueue.length > 0) {
      clipboard = clipQueue.pop() || '';
    }
    text = text.replace(/\[POPLAST\]/gi, '');
  }

  // [DELETECLIP=N] or [DELETECLIP:N]
  text = text.replace(/\[DELETECLIP(?:[:=](\d+))?\]/gi, (_, idxStr) => {
    const idx = parseInt(idxStr || '0', 10);
    detected.push({ tag: `[DELETECLIP=${idx}]`, category: 'macro', description: `Deletes clip at index ${idx} from queue` });
    if (idx >= 0 && idx < clipQueue.length) {
      clipQueue.splice(idx, 1);
    }
    return '';
  });

  // [CLEARPOPUP]
  if (text.includes('[CLEARPOPUP]')) {
    detected.push({ tag: '[CLEARPOPUP]', category: 'macro', description: 'Clears volatile clip queue' });
    clipQueue.length = 0;
    text = text.replace(/\[CLEARPOPUP\]/gi, '');
  }

  // [CLEARREMOVED]
  if (text.includes('[CLEARREMOVED]')) {
    detected.push({ tag: '[CLEARREMOVED]', category: 'macro', description: 'Purges removed clips / recycle bin' });
    text = text.replace(/\[CLEARREMOVED\]/gi, '');
  }

  // [PREPENDCLIPBOARD="prefix"] and [APPENDCLIPBOARD="suffix"]
  text = text.replace(/\[PREPENDCLIPBOARD="([^"]*)"\]/gi, (_, prefix) => {
    detected.push({ tag: `[PREPENDCLIPBOARD="${prefix}"]`, category: 'macro', description: `Prepends "${prefix}" to clipboard` });
    clipboard = prefix + clipboard;
    return '';
  });
  text = text.replace(/\[APPENDCLIPBOARD="([^"]*)"\]/gi, (_, suffix) => {
    detected.push({ tag: `[APPENDCLIPBOARD="${suffix}"]`, category: 'macro', description: `Appends "${suffix}" to clipboard` });
    clipboard = clipboard + suffix;
    return '';
  });

  // [CLIPBOARDSPLIT SEPARATOR="..."] and [SPLITPIECE=N]
  let splitPieces: string[] = [];
  const splitRegex = /\[CLIPBOARDSPLIT(?:\s+SEPARATOR=|\s*=)?"([^"]*)"\]/i;
  const splitMatch = splitRegex.exec(text);
  if (splitMatch) {
    let sep = splitMatch[1];
    if (sep === '\\n') sep = '\n';
    else if (sep === '\\t') sep = '\t';
    else if (sep === '') sep = ',';
    detected.push({ tag: `[CLIPBOARDSPLIT SEPARATOR="${splitMatch[1]}"]`, category: 'macro', description: `Splits clipboard by "${splitMatch[1]}"` });
    splitPieces = clipboard.split(sep);
    text = text.replace(splitRegex, '');
  }
  text = text.replace(/\[SPLITPIECE(?:[:=](\d+))?\]/gi, (_, idxStr) => {
    const idx = parseInt(idxStr || '0', 10);
    detected.push({ tag: `[SPLITPIECE=${idx}]`, category: 'variable', description: `Inserts split piece ${idx}` });
    return splitPieces[idx] ?? '';
  });

  // [MOVECLIP=from TO=to]
  text = text.replace(/\[MOVECLIP(?:[:=]|=")?(\d+)"?\s+TO(?:[:=]|=")?(\d+)"?\]/gi, (_, fromStr, toStr) => {
    const from = parseInt(fromStr, 10);
    const to = parseInt(toStr, 10);
    detected.push({ tag: `[MOVECLIP=${from} TO=${to}]`, category: 'macro', description: `Moves clip from index ${from} to ${to}` });
    if (from >= 0 && from < clipQueue.length && to >= 0 && to < clipQueue.length && from !== to) {
      const [item] = clipQueue.splice(from, 1);
      clipQueue.splice(to, 0, item);
    }
    return '';
  });

  // [TOCLIPBOARD=index] and [CLEAR]
  text = text.replace(/\[TOCLIPBOARD(?:=(\d+))?\]/gi, (_, idxStr) => {
    const idx = parseInt(idxStr || '0', 10);
    detected.push({ tag: `[TOCLIPBOARD=${idx}]`, category: 'macro', description: `Load clip queue item ${idx} into clipboard` });
    if (clipQueue[idx]) {
      clipboard = clipQueue[idx];
    }
    return '';
  });
  if (text.includes('[CLEAR]')) {
    detected.push({ tag: '[CLEAR]', category: 'macro', description: 'Clears active clipboard content' });
    clipboard = '';
    text = text.replace(/\[CLEAR\]/gi, '');
  }

  // [POPUPITEM=N] / [POPUPITEM:N]
  text = text.replace(/\[POPUPITEM(?:[:=](\d+))?\]/gi, (_, idxStr) => {
    const idx = parseInt(idxStr || '0', 10);
    detected.push({ tag: `[POPUPITEM=${idx}]`, category: 'variable', description: `Inserts queue item ${idx}` });
    return clipQueue[idx] || '';
  });

  // [PINNEDITEM=N] / [PINNEDITEM:N]
  text = text.replace(/\[PINNEDITEM(?:[:=](\d+))?\]/gi, (_, idxStr) => {
    const idx = parseInt(idxStr || '0', 10);
    detected.push({ tag: `[PINNEDITEM=${idx}]`, category: 'variable', description: `Inserts pinned item ${idx}` });
    return clipQueue.length > 0 ? (clipQueue[clipQueue.length - 1 - idx] || '') : '';
  });

  // 4. Page Context & Dynamic sequences
  if (text.includes('[URL]')) {
    detected.push({ tag: '[URL]', category: 'variable', description: 'Current browser tab URL' });
    text = text.replace(/\[URL\]/g, url);
  }
  if (text.includes('[PAGETITLE]')) {
    detected.push({ tag: '[PAGETITLE]', category: 'variable', description: 'Current web document title' });
    text = text.replace(/\[PAGETITLE\]/g, pageTitle);
  }
  if (text.includes('[DOMAIN]')) {
    detected.push({ tag: '[DOMAIN]', category: 'variable', description: 'Active website domain' });
    text = text.replace(/\[DOMAIN\]/g, domain);
  }

  text = text.replace(/\[RANDOM:(\d+):(\d+)\]/gi, (_, min, max) => {
    detected.push({ tag: `[RANDOM:${min}:${max}]`, category: 'macro', description: `Random number between ${min} and ${max}` });
    const nMin = parseInt(min, 10);
    const nMax = parseInt(max, 10);
    return Math.floor(Math.random() * (nMax - nMin + 1) + nMin).toString();
  });

  if (text.includes('[GUID]')) {
    detected.push({ tag: '[GUID]', category: 'macro', description: 'UUID v4 identifier' });
    text = text.replace(/\[GUID\]/g, 'a1b2c3d4-e5f6-47a8-b9c0-123456789abc');
  }

  // 4.5 Prompts: [PROMPT="..."] and [PROMPTOPTIONS="..."]
  text = text.replace(/\[PROMPT="([^"]*)"(?:\s+DEFAULT="([^"]*)")?\]/gi, (_, label, def) => {
    detected.push({ tag: `[PROMPT="${label}"]`, category: 'variable', description: `User prompt: ${label}` });
    foundVars.add(label);
    return variables[label] !== undefined && variables[label] !== '' ? variables[label] : (def || `[${label}]`);
  });
  text = text.replace(/\[PROMPTOPTIONS="([^"]*)"\s+OPTIONS="([^"]*)"\]/gi, (_, label, optsStr) => {
    const opts = optsStr.split('|').map((s: string) => s.trim()).filter(Boolean);
    detected.push({ tag: `[PROMPTOPTIONS="${label}"]`, category: 'variable', description: `Dropdown selection prompt: ${label}` });
    foundVars.add(label);
    return variables[label] !== undefined && variables[label] !== '' ? variables[label] : (opts[0] || `[${label}]`);
  });

  // 5. Date / Time tokens with custom formatting support
  const now = new Date();
  const dateStr = now.toISOString().split('T')[0];
  const timeStr = now.toTimeString().split(' ')[0];
  text = text.replace(/\[DATE(?:\s+FORMAT="([^"]*)"|="([^"]*)"|:([A-Za-z0-9_\-/: ]+))?\]/gi, (_, f1, f2, f3) => {
    const fmt = f1 || f2 || f3;
    detected.push({ tag: fmt ? `[DATE="${fmt}"]` : '[DATE]', category: 'variable', description: 'Formatted current date' });
    if (!fmt) return dateStr;
    const yyyy = now.getFullYear().toString();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const hh = String(now.getHours()).padStart(2, '0');
    const min = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    return fmt
      .replace(/YYYY/g, yyyy)
      .replace(/YY/g, yyyy.substring(2))
      .replace(/MM/g, mm)
      .replace(/DD/g, dd)
      .replace(/HH/g, hh)
      .replace(/mm/g, min)
      .replace(/SS|ss/g, ss);
  });
  text = text.replace(/\[TIME\]/gi, timeStr).replace(/\[DATETIME\]/gi, `${dateStr} ${timeStr}`);

  // 6. Multi-Clip Queue & PopClip
  text = text.replace(/\[POPCLIP\]|\{\{popclip\}\}/gi, () => {
    detected.push({ tag: '[POPCLIP]', category: 'variable', description: 'Pops next sequential clip from queue' });
    return clipQueue[0] ?? clipboard;
  });

  text = text.replace(/\[CLIPBOARD\((\d+)\)\]|\{\{clip:(\d+)\}\}/gi, (_, p1, p2) => {
    const idx = parseInt(p1 || p2, 10);
    detected.push({ tag: `{{clip:${idx}}}`, category: 'variable', description: `Index ${idx} from multi-clip queue` });
    return clipQueue[idx] ?? `[Clip #${idx}]`;
  });

  // 7. Clipboard Find & Replace (with escape sequence decoding: \n, \t, \r, \uXXXX)
  const findCaseRe = /\[(?:CLIPBOARDFINDCASE|CLIPBOARDCASEFIND)="([^"]+)"\s+REPLACE="([^"]*)"\]/gi;
  let findMatch: RegExpExecArray | null;
  let activeClip = clipboard;
  while ((findMatch = findCaseRe.exec(text)) !== null) {
    const rawTarget = findMatch[1];
    const rawRepl = findMatch[2];
    const target = unescapeMacroArg(rawTarget);
    const repl = unescapeMacroArg(rawRepl);
    detected.push({ tag: '[CLIPBOARDFINDCASE]', category: 'filter', description: `Case-sensitive replacement: "${rawTarget}" -> "${rawRepl}"` });
    activeClip = activeClip.split(target).join(repl);
  }
  text = text.replace(findCaseRe, '');

  const findCiRe = /\[CLIPBOARDFIND="([^"]+)"\s+REPLACE="([^"]*)"\]/gi;
  while ((findMatch = findCiRe.exec(text)) !== null) {
    const rawTarget = findMatch[1];
    const rawRepl = findMatch[2];
    const target = unescapeMacroArg(rawTarget);
    const repl = unescapeMacroArg(rawRepl);
    detected.push({ tag: '[CLIPBOARDFIND]', category: 'filter', description: `Case-insensitive replacement: "${rawTarget}" -> "${rawRepl}"` });
    const regex = new RegExp(target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    activeClip = activeClip.replace(regex, repl);
  }
  text = text.replace(findCiRe, '');

  if (text.includes('[CLIPBOARDUPPER]')) {
    detected.push({ tag: '[CLIPBOARDUPPER]', category: 'filter', description: 'Converts clipboard to UPPERCASE' });
    activeClip = activeClip.toUpperCase();
    text = text.replace(/\[CLIPBOARDUPPER\]/gi, '');
  }
  if (text.includes('[CLIPBOARDLOWER]')) {
    detected.push({ tag: '[CLIPBOARDLOWER]', category: 'filter', description: 'Converts clipboard to lowercase' });
    activeClip = activeClip.toLowerCase();
    text = text.replace(/\[CLIPBOARDLOWER\]/gi, '');
  }
  if (text.includes('[CLIPBOARDCAPWORDS]')) {
    detected.push({ tag: '[CLIPBOARDCAPWORDS]', category: 'filter', description: 'Capitalizes Each Word of clipboard' });
    activeClip = activeClip.replace(/\b\w/g, c => c.toUpperCase());
    text = text.replace(/\[CLIPBOARDCAPWORDS\]/gi, '');
  }
  if (text.includes('[CLIPBOARDINVERSE]')) {
    detected.push({ tag: '[CLIPBOARDINVERSE]', category: 'filter', description: 'Inverts case of clipboard characters' });
    activeClip = Array.from(activeClip).map(c => c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase()).join('');
    text = text.replace(/\[CLIPBOARDINVERSE\]/gi, '');
  }
  if (text.includes('[TRIMCLIPBOARD]') || text.includes('[CLIPBOARDTRIM]')) {
    detected.push({ tag: '[CLIPBOARDTRIM]', category: 'filter', description: 'Trims surrounding whitespace of clipboard' });
    activeClip = activeClip.trim();
    text = text.replace(/\[(?:TRIMCLIPBOARD|CLIPBOARDTRIM)\]/gi, '');
  }

  // [CLIPBOARDFROMFILE="filepath"] and [TOTEXTFILE="filepath"]
  text = text.replace(/\[CLIPBOARDFROMFILE="([^"]*)"\]/gi, (_, filePath) => {
    detected.push({ tag: `[CLIPBOARDFROMFILE="${filePath}"]`, category: 'macro', description: `Loads clipboard from file "${filePath}"` });
    return '';
  });
  text = text.replace(/\[TOTEXTFILE="([^"]*)"(?:\s+CONTENT="([^"]*)")?\]/gi, (_, filePath) => {
    detected.push({ tag: `[TOTEXTFILE="${filePath}"]`, category: 'macro', description: `Writes to file "${filePath}"` });
    return '';
  });

  // 8. Base selection and clipboard
  text = text.replace(/\[SELECTION\]|\{\{selection\}\}/gi, () => {
    detected.push({ tag: '{{selection}}', category: 'variable', description: 'Active highlighted text in browser/editor' });
    return selection;
  });
  text = text.replace(/\[CLIPBOARD\]|\{\{clipboard\}\}/gi, () => {
    detected.push({ tag: '{{clipboard}}', category: 'variable', description: 'Current system clipboard content' });
    return activeClip;
  });

  // 9. Standard Mustache / Handlebars variables & pipes
  text = text.replace(/\{\{([^}]+)\}\}/g, (fullMatch, expr) => {
    const trimmed = expr.trim();
    if (trimmed.startsWith('#') || trimmed.startsWith('/')) return fullMatch;

    let varName = trimmed;
    let filter = '';
    if (trimmed.includes('|')) {
      const parts = trimmed.split('|');
      varName = parts[0].trim();
      filter = parts.slice(1).join('|').trim();
    }

    let defaultVal = '';
    if (varName.includes('=')) {
      const eqParts = varName.split('=');
      varName = eqParts[0].trim();
      defaultVal = eqParts[1].trim();
    }
    if (varName.includes(':')) {
      const colParts = varName.split(':');
      varName = colParts[0].trim();
      if (!defaultVal && colParts[1]) {
        defaultVal = colParts[1].split('|')[0].trim();
      }
    }

    foundVars.add(varName);

    let val = variables[varName] !== undefined && variables[varName] !== '' 
      ? variables[varName] 
      : (defaultVal || fullMatch);

    // Apply pipe filter if any
    if (filter && val !== fullMatch) {
      detected.push({ tag: `| ${filter}`, category: 'filter', description: `Pipe transformation: ${filter}` });
      val = applyClientFilter(val, filter);
    }

    return val;
  });

  return {
    resolved: text,
    detectedTokens: detected,
    variables: Array.from(foundVars)
  };
}

function applyClientFilter(input: string, filter: string): string {
  const parts = filter.split(':');
  const name = parts[0].trim().toLowerCase();
  switch (name) {
    case 'upper':
      return input.toUpperCase();
    case 'lower':
      return input.toLowerCase();
    case 'trim':
      return input.trim();
    case 'single_line':
      return input.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
    case 'clean_spaces':
      return cleanSpaces(input);
    case 'strip_html':
      return stripHtml(input);
    case 'html_table_to_markdown':
    case 'table2md':
      return htmlTableToMarkdown(input);
    case 'extract_urls':
    case 'urls':
      return extractUrls(input).join('\n');
    case 'extract_emails':
    case 'emails':
      return extractEmails(input).join('\n');
    case 'dedup_lines':
    case 'unique':
      return dedupLines(input);
    case 'sort_lines':
    case 'sort': {
      const isDesc = parts[1]?.toLowerCase() === 'desc';
      return sortLines(input, isDesc);
    }
    case 'split': {
      const sep = parts[1] || ',';
      const pieceIdx = parseInt(parts[2] || '0', 10);
      const pieces = input.split(sep);
      return pieces[pieceIdx] || '';
    }
    case 'codeblock': {
      const lang = parts[1] || '';
      return `\`\`\`${lang}\n${input}\n\`\`\``;
    }
    case 'word_count':
      return input.split(/\s+/).filter(Boolean).length.toString();
    case 'line_count':
      return input.split(/\r?\n/).length.toString();
    case 'reverse':
      return input.split('').reverse().join('');
    case 'capwords':
      return capWords(input);
    case 'inverse':
      return inverseCase(input);
    default:
      return input;
  }
}
