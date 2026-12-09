import React, { useState, useMemo } from 'react';
import { toast } from 'sonner';
import { useSecurityStore } from '../state/securityStore';
import { copyText, readText } from '../utils/clipboard';
import { ArrowLeftRight, CaseSensitive, Clipboard, Eraser, Files, Inbox, Link, LockOpen, Package, RefreshCw, Save, Search, Signal, Sparkles, Tag, TrendingDown, TriangleAlert, Zap } from 'lucide-react';
import { Icon } from '../components/Icon';
import { Tooltip } from '../components/Tooltip';

export const InspectorPage: React.FC = () => {
  const [text, setText] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const { addClipToQueue, scanForSecrets } = useSecurityStore();

  const updateTextWithHistory = (newVal: string) => {
    setHistory(prev => [text, ...prev].slice(0, 20));
    setText(newVal);
  };

  const undo = () => {
    if (history.length === 0) return;
    const [previous, ...rest] = history;
    setText(previous);
    setHistory(rest);
    toast.info('Reverted to previous state');
  };

  // Real-time Text Analytics
  const stats = useMemo(() => {
    const raw = text || '';
    const charCount = raw.length;
    const nonSpaceCount = raw.replace(/\s/g, '').length;
    const lines = raw === '' ? 0 : raw.split('\n').length;
    const words = raw.trim() === '' ? 0 : raw.trim().split(/\s+/).length;
    const byteSize = new Blob([raw]).size;
    const estimatedTokens = Math.ceil(charCount / 4);
    const hasCRLF = raw.includes('\r\n');
    const secretIssues = scanForSecrets(raw);

    let detectedFormat = 'Plain Text';
    const trimmed = raw.trim();
    if (secretIssues.length > 0) {
      detectedFormat = 'Credential / Secret';
    } else if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        JSON.parse(trimmed);
        detectedFormat = 'Valid JSON';
      } catch {
        detectedFormat = 'Malformed JSON';
      }
    } else if (/<([a-z]+)([^<]+)*(?:>(.*)<\/\1>|\s*\/>)/i.test(trimmed)) {
      detectedFormat = 'HTML / XML';
    } else if (/^(https?:\/\/[^\s]+)$/i.test(trimmed)) {
      detectedFormat = 'Web URL';
    } else if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(trimmed)) {
      detectedFormat = 'UUID / GUID';
    } else if (/^[A-Za-z0-9+/=]{40,}$/.test(trimmed) && trimmed.length % 4 === 0) {
      detectedFormat = 'Base64 Encoded';
    } else if (trimmed.includes('# ') || trimmed.includes('```') || trimmed.includes('- [ ]')) {
      detectedFormat = 'Markdown';
    } else if (/^(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER)\b/i.test(trimmed)) {
      detectedFormat = 'SQL Query';
    }

    return {
      charCount,
      nonSpaceCount,
      lines,
      words,
      byteSize,
      estimatedTokens,
      hasCRLF,
      detectedFormat,
      secretIssues
    };
  }, [text, scanForSecrets]);

  // Transformations
  const applyCleanSpaces = () => {
    const cleaned = text
      .split('\n')
      .map(line => line.replace(/[ \t]+/g, ' ').trim())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    updateTextWithHistory(cleaned);
    toast.success('Cleaned redundant spaces and blank lines');
  };

  const applyStripHtml = () => {
    let s = text.replace(/<br\s*\/?>/gi, '\n');
    s = s.replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n');
    s = s.replace(/<[^>]+>/g, '');
    s = s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    updateTextWithHistory(s.trim());
    toast.success('Stripped HTML tags and converted blocks');
  };

  const applyCapWords = () => {
    updateTextWithHistory(text.replace(/\b\w/g, c => c.toUpperCase()));
    toast.success('Capitalized each word');
  };

  const applyInverseCase = () => {
    const res = Array.from(text).map(c => {
      if (c === c.toUpperCase() && c !== c.toLowerCase()) return c.toLowerCase();
      if (c === c.toLowerCase() && c !== c.toUpperCase()) return c.toUpperCase();
      return c;
    }).join('');
    updateTextWithHistory(res);
    toast.success('Swapped character casing');
  };

  const applyDedupLines = () => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const line of text.split('\n')) {
      if (!seen.has(line)) {
        seen.add(line);
        out.push(line);
      }
    }
    updateTextWithHistory(out.join('\n'));
    toast.success('Deduplicated identical lines');
  };

  const applySortLines = (desc = false) => {
    const lines = text.split('\n');
    lines.sort((a, b) => desc ? b.localeCompare(a) : a.localeCompare(b));
    updateTextWithHistory(lines.join('\n'));
    toast.success(`Sorted lines ${desc ? 'Z-A' : 'A-Z'}`);
  };

  const applyJsonPrettify = () => {
    try {
      const parsed = JSON.parse(text);
      updateTextWithHistory(JSON.stringify(parsed, null, 2));
      toast.success('Formatted JSON');
    } catch (e) {
      toast.error(`Invalid JSON: ${(e as Error).message}`);
    }
  };

  const applyJsonMinify = () => {
    try {
      const parsed = JSON.parse(text);
      updateTextWithHistory(JSON.stringify(parsed));
      toast.success('Minified JSON to single line');
    } catch (e) {
      toast.error(`Invalid JSON: ${(e as Error).message}`);
    }
  };

  const applyUrlEncode = () => {
    updateTextWithHistory(encodeURIComponent(text));
    toast.success('URL encoded');
  };

  const applyUrlDecode = () => {
    try {
      updateTextWithHistory(decodeURIComponent(text));
      toast.success('URL decoded');
    } catch (e) {
      toast.error(`Failed to decode URL: ${(e as Error).message}`);
    }
  };

  const handlePasteClipboard = async () => {
    try {
      const clip = await readText();
      if (clip) {
        updateTextWithHistory(clip);
        toast.success('Pasted from the clipboard');
      }
    } catch {
      toast.error('Could not access system clipboard');
    }
  };

  const handleCopy = () => {
    copyText(text);
    toast.success('Copied to the clipboard');
  };

  const handlePushQueue = () => {
    addClipToQueue(text);
    toast.success('Added to the clip queue');
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xl"><Icon as={Search} /></span>
            <h1 className="text-2xl font-bold text-primary">Text inspector</h1>
            <span className={`text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full border ${
              stats.secretIssues.length > 0
                ? 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                : 'bg-primary-500/10 text-primary-400 border-primary-500/20'
            }`}>
              {stats.detectedFormat}
            </span>
          </div>
          <p className="text-sm text-secondary">
            Count characters, words and tokens, spot secrets, and clean up text.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {history.length > 0 && (
            <Tooltip content="Undo the last change">
              <button
                onClick={undo}
                className="px-3 py-1.5 rounded-xl bg-canvas hover:bg-surface-elevated text-secondary hover:text-primary text-xs font-medium border border-border-subtle transition-all flex items-center gap-1.5"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
                </svg>
                <span>Undo ({history.length})</span>
              </button>
            </Tooltip>
          )}

          <button
            onClick={handlePasteClipboard}
            className="px-3 py-1.5 rounded-xl bg-canvas hover:bg-surface-elevated text-primary text-xs font-medium border border-border-subtle transition-all flex items-center gap-1.5"
          >
            <span><Icon as={Clipboard} /></span>
            <span>Paste Clipboard</span>
          </button>

          <button
            onClick={handleCopy}
            className="px-3.5 py-1.5 bg-primary-600 hover:bg-primary-500 text-white text-xs font-semibold rounded-xl shadow-sm transition-all flex items-center gap-1.5"
          >
            <span><Icon as={Save} /></span>
            <span>Copy Result</span>
          </button>

          <button
            onClick={handlePushQueue}
            className="px-3 py-1.5 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 text-xs font-semibold rounded-xl border border-emerald-500/20 transition-all flex items-center gap-1.5"
          >
            <span><Icon as={Inbox} /></span>
            <span>Add to queue</span>
          </button>
        </div>
      </div>

      {/* Metrics Banner */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-6">
        <div className="p-3.5 rounded-xl bg-surface border border-border-subtle shadow-sm text-center">
          <span className="text-[10px] text-muted uppercase font-semibold block mb-0.5">Characters</span>
          <span className="text-base font-bold text-primary font-mono">{stats.charCount.toLocaleString()}</span>
        </div>
        <div className="p-3.5 rounded-xl bg-surface border border-border-subtle shadow-sm text-center">
          <span className="text-[10px] text-muted uppercase font-semibold block mb-0.5">Non-Space</span>
          <span className="text-base font-bold text-primary font-mono">{stats.nonSpaceCount.toLocaleString()}</span>
        </div>
        <div className="p-3.5 rounded-xl bg-surface border border-border-subtle shadow-sm text-center">
          <span className="text-[10px] text-muted uppercase font-semibold block mb-0.5">Words</span>
          <span className="text-base font-bold text-primary font-mono">{stats.words.toLocaleString()}</span>
        </div>
        <div className="p-3.5 rounded-xl bg-surface border border-border-subtle shadow-sm text-center">
          <span className="text-[10px] text-muted uppercase font-semibold block mb-0.5">Lines</span>
          <span className="text-base font-bold text-primary font-mono">{stats.lines.toLocaleString()}</span>
        </div>
        <div className="p-3.5 rounded-xl bg-surface border border-border-subtle shadow-sm text-center">
          <span className="text-[10px] text-muted uppercase font-semibold block mb-0.5">Est. LLM Tokens</span>
          <span className="text-base font-bold text-indigo-400 font-mono">~{stats.estimatedTokens.toLocaleString()}</span>
        </div>
        <div className="p-3.5 rounded-xl bg-surface border border-border-subtle shadow-sm text-center">
          <span className="text-[10px] text-muted uppercase font-semibold block mb-0.5">Encoding & Size</span>
          <span className="text-base font-bold text-secondary font-mono">{stats.byteSize} B • {stats.hasCRLF ? 'CRLF' : 'LF'}</span>
        </div>
      </div>

      {/* Secret Warning Banner */}
      {stats.secretIssues.length > 0 && (
        <div className="mb-6 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-3 shadow-sm">
          <span className="text-xl"><Icon as={TriangleAlert} /></span>
          <div>
            <span className="font-bold text-sm block">This text looks like it contains a secret</span>
            <span className="text-rose-400">{stats.secretIssues.map(i => `${i.type} (${i.snippet})`).join(', ')}</span>
          </div>
        </div>
      )}

      {/* Workspace Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Editor Main */}
        <div className="lg:col-span-8 flex flex-col">
          <div className="p-4 bg-surface rounded-2xl border border-border-subtle shadow-sm flex flex-col h-[600px]">
            <div className="flex items-center justify-between pb-3 border-b border-border-subtle/60 mb-3">
              <span className="text-xs font-semibold text-primary">Text</span>
            </div>
            <textarea
              value={text}
              onChange={e => setText(e.target.value)}
              className="flex-1 w-full p-4 bg-canvas border border-border-subtle rounded-xl text-primary font-mono text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-primary-500/40 resize-none"
              aria-label="Text to inspect"
              placeholder="Paste or type text to inspect..."
            />
          </div>
        </div>

        {/* Transforms Toolbox */}
        <div className="lg:col-span-4 space-y-4">
          <div className="p-5 bg-surface rounded-2xl border border-border-subtle shadow-sm">
            <h2 className="text-xs font-bold uppercase tracking-wider text-muted mb-3 flex items-center gap-2">
              <span><Icon as={Zap} /></span>
              <span>Transforms</span>
            </h2>

            <div className="space-y-2">
              <button
                onClick={applyCleanSpaces}
                className="w-full px-3.5 py-2.5 text-xs font-medium text-left rounded-xl bg-surface-elevated hover:bg-primary-500/10 hover:text-primary-400 border border-border-subtle transition-all flex items-center justify-between group"
              >
                <div className="flex items-center gap-2">
                  <span><Icon as={Eraser} /></span>
                  <span>Clean Spaces</span>
                </div>
                <span className="text-[10px] text-muted group-hover:text-primary-400">Collapse spaces & blank lines</span>
              </button>

              <button
                onClick={applyStripHtml}
                className="w-full px-3.5 py-2.5 text-xs font-medium text-left rounded-xl bg-surface-elevated hover:bg-primary-500/10 hover:text-primary-400 border border-border-subtle transition-all flex items-center justify-between group"
              >
                <div className="flex items-center gap-2">
                  <span><Icon as={Tag} /></span>
                  <span>Strip HTML</span>
                </div>
                <span className="text-[10px] text-muted group-hover:text-primary-400">Remove tags & decode</span>
              </button>

              <button
                onClick={applyCapWords}
                className="w-full px-3.5 py-2.5 text-xs font-medium text-left rounded-xl bg-surface-elevated hover:bg-primary-500/10 hover:text-primary-400 border border-border-subtle transition-all flex items-center justify-between group"
              >
                <div className="flex items-center gap-2">
                  <span><Icon as={CaseSensitive} /></span>
                  <span>Capitalize Words</span>
                </div>
                <span className="text-[10px] text-muted group-hover:text-primary-400">Title Case format</span>
              </button>

              <button
                onClick={applyInverseCase}
                className="w-full px-3.5 py-2.5 text-xs font-medium text-left rounded-xl bg-surface-elevated hover:bg-primary-500/10 hover:text-primary-400 border border-border-subtle transition-all flex items-center justify-between group"
              >
                <div className="flex items-center gap-2">
                  <span><Icon as={RefreshCw} /></span>
                  <span>Swap / Inverse Case</span>
                </div>
                <span className="text-[10px] text-muted group-hover:text-primary-400">Invert aA <Icon as={ArrowLeftRight} /> Aa</span>
              </button>

              <button
                onClick={applyDedupLines}
                className="w-full px-3.5 py-2.5 text-xs font-medium text-left rounded-xl bg-surface-elevated hover:bg-primary-500/10 hover:text-primary-400 border border-border-subtle transition-all flex items-center justify-between group"
              >
                <div className="flex items-center gap-2">
                  <span><Icon as={Files} /></span>
                  <span>Dedup Lines</span>
                </div>
                <span className="text-[10px] text-muted group-hover:text-primary-400">Unique lines only</span>
              </button>

              <button
                onClick={() => applySortLines(false)}
                className="w-full px-3.5 py-2.5 text-xs font-medium text-left rounded-xl bg-surface-elevated hover:bg-primary-500/10 hover:text-primary-400 border border-border-subtle transition-all flex items-center justify-between group"
              >
                <div className="flex items-center gap-2">
                  <span><Icon as={Signal} /></span>
                  <span>Sort Lines (A-Z)</span>
                </div>
                <span className="text-[10px] text-muted group-hover:text-primary-400">Alphabetical sort</span>
              </button>

              <button
                onClick={() => applySortLines(true)}
                className="w-full px-3.5 py-2.5 text-xs font-medium text-left rounded-xl bg-surface-elevated hover:bg-primary-500/10 hover:text-primary-400 border border-border-subtle transition-all flex items-center justify-between group"
              >
                <div className="flex items-center gap-2">
                  <span><Icon as={TrendingDown} /></span>
                  <span>Sort Lines (Z-A)</span>
                </div>
                <span className="text-[10px] text-muted group-hover:text-primary-400">Reverse sort</span>
              </button>

              <button
                onClick={applyJsonPrettify}
                className="w-full px-3.5 py-2.5 text-xs font-medium text-left rounded-xl bg-surface-elevated hover:bg-primary-500/10 hover:text-primary-400 border border-border-subtle transition-all flex items-center justify-between group"
              >
                <div className="flex items-center gap-2">
                  <span><Icon as={Sparkles} /></span>
                  <span>Prettify JSON</span>
                </div>
                <span className="text-[10px] text-muted group-hover:text-primary-400">2-space indent</span>
              </button>

              <button
                onClick={applyJsonMinify}
                className="w-full px-3.5 py-2.5 text-xs font-medium text-left rounded-xl bg-surface-elevated hover:bg-primary-500/10 hover:text-primary-400 border border-border-subtle transition-all flex items-center justify-between group"
              >
                <div className="flex items-center gap-2">
                  <span><Icon as={Package} /></span>
                  <span>Minify JSON</span>
                </div>
                <span className="text-[10px] text-muted group-hover:text-primary-400">Single line</span>
              </button>

              <button
                onClick={applyUrlEncode}
                className="w-full px-3.5 py-2.5 text-xs font-medium text-left rounded-xl bg-surface-elevated hover:bg-primary-500/10 hover:text-primary-400 border border-border-subtle transition-all flex items-center justify-between group"
              >
                <div className="flex items-center gap-2">
                  <span><Icon as={Link} /></span>
                  <span>URL Encode</span>
                </div>
                <span className="text-[10px] text-muted group-hover:text-primary-400">URI component</span>
              </button>

              <button
                onClick={applyUrlDecode}
                className="w-full px-3.5 py-2.5 text-xs font-medium text-left rounded-xl bg-surface-elevated hover:bg-primary-500/10 hover:text-primary-400 border border-border-subtle transition-all flex items-center justify-between group"
              >
                <div className="flex items-center gap-2">
                  <span><Icon as={LockOpen} /></span>
                  <span>URL Decode</span>
                </div>
                <span className="text-[10px] text-muted group-hover:text-primary-400">Unescape URI</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
