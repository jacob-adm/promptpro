import React, { useState, useMemo } from 'react';
import { toast } from 'sonner';
import { useSecurityStore } from '../state/securityStore';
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
} from '../utils/textTransformPipeline';
import { copyText } from '../utils/clipboard';
import { BarChart3, CaseSensitive, Clipboard, Eraser, Files, Inbox, Link, LockOpen, Mail, Package, RefreshCw, Search, Signal, Sparkles, Tag, TriangleAlert } from 'lucide-react';
import { Icon } from './Icon';
import { Tooltip } from './Tooltip';

interface TextInspectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialText?: string;
  onApplyTransform?: (transformed: string) => void;
}

export const TextInspectorModal: React.FC<TextInspectorModalProps> = ({
  isOpen,
  onClose,
  initialText = '',
  onApplyTransform
}) => {
  const [text, setText] = useState(initialText);
  const { addClipToQueue, scanForSecrets } = useSecurityStore();

  React.useEffect(() => {
    if (isOpen) {
      setText(initialText);
    }
  }, [isOpen, initialText]);

  // Real-time Text Analytics
  const stats = useMemo(() => {
    const raw = text || '';
    const charCount = raw.length;
    const nonSpaceCount = raw.replace(/\s/g, '').length;
    const lines = raw === '' ? 0 : raw.split('\n').length;
    const words = raw.trim() === '' ? 0 : raw.trim().split(/\s+/).length;
    const byteSize = new Blob([raw]).size;
    // Approximated LLM token count (~4 characters per token on average)
    const estimatedTokens = Math.ceil(charCount / 4);
    const hasCRLF = raw.includes('\r\n');
    const secretIssues = scanForSecrets(raw);

    // Detect format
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

  if (!isOpen) return null;

  // Transformation Handlers
  const applyCleanSpaces = () => {
    setText(cleanSpaces(text));
    toast.success('Cleaned redundant spaces and blank lines');
  };

  const applyStripHtml = () => {
    setText(stripHtml(text));
    toast.success('Stripped HTML tags and decoded entities');
  };

  const applyCapWords = () => {
    setText(capWords(text));
    toast.success('Converted to Capitalize Words (Title Case)');
  };

  const applyInverseCase = () => {
    setText(inverseCase(text));
    toast.success('Inverted character case');
  };

  const applyDedupLines = () => {
    setText(dedupLines(text));
    toast.success('Deduplicated duplicate lines');
  };

  const applySortLines = (desc = false) => {
    setText(sortLines(text, desc));
    toast.success(`Sorted lines ${desc ? 'Z-A' : 'A-Z'}`);
  };

  const applyTableToMarkdown = () => {
    const res = htmlTableToMarkdown(text);
    if (res !== text) {
      setText(res);
      toast.success('Converted HTML table to Markdown table');
    } else {
      toast.info('No <table> elements detected in text');
    }
  };

  const applyExtractUrls = () => {
    const urls = extractUrls(text);
    if (urls.length > 0) {
      setText(urls.join('\n'));
      toast.success(`Extracted ${urls.length} unique URLs`);
    } else {
      toast.info('No URLs detected in text');
    }
  };

  const applyExtractEmails = () => {
    const emails = extractEmails(text);
    if (emails.length > 0) {
      setText(emails.join('\n'));
      toast.success(`Extracted ${emails.length} unique emails`);
    } else {
      toast.info('No email addresses detected in text');
    }
  };

  const applyJsonPrettify = () => {
    try {
      const parsed = JSON.parse(text);
      setText(JSON.stringify(parsed, null, 2));
      toast.success('Prettified JSON formatted');
    } catch (e) {
      toast.error(`Invalid JSON: ${(e as Error).message}`);
    }
  };

  const applyJsonMinify = () => {
    try {
      const parsed = JSON.parse(text);
      setText(JSON.stringify(parsed));
      toast.success('Minified JSON to single line');
    } catch (e) {
      toast.error(`Invalid JSON: ${(e as Error).message}`);
    }
  };

  const applyUrlEncode = () => {
    setText(encodeURIComponent(text));
    toast.success('URL Encoded');
  };

  const applyUrlDecode = () => {
    try {
      setText(decodeURIComponent(text));
      toast.success('URL Decoded');
    } catch (e) {
      toast.error(`Failed to decode URL: ${(e as Error).message}`);
    }
  };

  const handleCopy = () => {
    copyText(text);
    toast.success('Copied inspected text to clipboard');
  };

  const handlePushQueue = () => {
    addClipToQueue(text);
    toast.success('Added to the clip queue');
  };

  const handleApply = () => {
    if (onApplyTransform) {
      onApplyTransform(text);
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="inspector-title"
    >
      <div className="relative w-full max-w-4xl bg-surface border border-border-subtle rounded-2xl shadow-elevated flex flex-col max-h-[92vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border-subtle bg-surface-elevated/40">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-500/10 text-indigo-400 flex items-center justify-center text-base border border-indigo-500/20">
              <Icon as={Search} />
            </div>
            <div>
              <h2 id="inspector-title" className="text-base font-bold text-primary flex items-center gap-2">
                Text inspector
                <span className={`text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full border ${
                  stats.secretIssues.length > 0
                    ? 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                    : 'bg-primary-500/10 text-primary-400 border-primary-500/20'
                }`}>
                  {stats.detectedFormat}
                </span>
              </h2>
              <p className="text-xs text-muted">
                Count, check and clean up text
              </p>
            </div>
          </div>

          <Tooltip content="Close the Inspector" isName>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-secondary hover:text-primary hover:bg-surface-elevated transition-colors"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </Tooltip>
        </div>

        {/* Live Metrics Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 p-4 bg-canvas border-b border-border-subtle text-xs">
          <div className="p-2.5 rounded-xl bg-surface border border-border-subtle/60 text-center">
            <span className="text-[10px] text-muted uppercase font-semibold block">Characters</span>
            <span className="text-sm font-bold text-primary font-mono">{stats.charCount.toLocaleString()}</span>
          </div>
          <div className="p-2.5 rounded-xl bg-surface border border-border-subtle/60 text-center">
            <span className="text-[10px] text-muted uppercase font-semibold block">Non-Space</span>
            <span className="text-sm font-bold text-primary font-mono">{stats.nonSpaceCount.toLocaleString()}</span>
          </div>
          <div className="p-2.5 rounded-xl bg-surface border border-border-subtle/60 text-center">
            <span className="text-[10px] text-muted uppercase font-semibold block">Words</span>
            <span className="text-sm font-bold text-primary font-mono">{stats.words.toLocaleString()}</span>
          </div>
          <div className="p-2.5 rounded-xl bg-surface border border-border-subtle/60 text-center">
            <span className="text-[10px] text-muted uppercase font-semibold block">Lines</span>
            <span className="text-sm font-bold text-primary font-mono">{stats.lines.toLocaleString()}</span>
          </div>
          <div className="p-2.5 rounded-xl bg-surface border border-border-subtle/60 text-center">
            <span className="text-[10px] text-muted uppercase font-semibold block">Est. Tokens</span>
            <span className="text-sm font-bold text-indigo-400 font-mono">~{stats.estimatedTokens.toLocaleString()}</span>
          </div>
          <div className="p-2.5 rounded-xl bg-surface border border-border-subtle/60 text-center">
            <span className="text-[10px] text-muted uppercase font-semibold block">Size</span>
            <span className="text-sm font-bold text-secondary font-mono">{stats.byteSize} B</span>
          </div>
        </div>

        {/* Secret Warning Banner */}
        {stats.secretIssues.length > 0 && (
          <div className="mx-6 mt-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-3">
            <span className="text-base"><Icon as={TriangleAlert} /></span>
            <div>
              <span className="font-semibold block">This text looks like it contains a secret</span>
              <span>{stats.secretIssues.map(i => `${i.type} (${i.snippet})`).join(', ')}</span>
            </div>
          </div>
        )}

        {/* Body Editor & Toolbar */}
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden p-6 gap-6">
          {/* Text Area */}
          <div className="flex-1 flex flex-col min-h-[240px]">
            <label className="text-xs font-semibold text-secondary mb-1.5 flex items-center justify-between">
              <span>Text</span>
              <span className="text-[11px] font-mono text-muted">{stats.hasCRLF ? 'CRLF (Windows)' : 'LF (Unix)'}</span>
            </label>
            <textarea
              value={text}
              onChange={e => setText(e.target.value)}
              placeholder="Paste or write text to inspect and transform..."
              className="flex-1 w-full p-3.5 bg-canvas border border-border-subtle rounded-xl text-primary font-mono text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-primary-500/40 resize-none"
            />
          </div>

          {/* Transformation Tools Sidebar */}
          <div className="w-full md:w-64 flex flex-col gap-2 overflow-y-auto">
            <span className="text-xs font-semibold text-secondary mb-1 uppercase tracking-wider text-[10px]">
              Transforms
            </span>

            <div className="grid grid-cols-2 md:grid-cols-1 gap-1.5">
              <Tooltip content="Collapse extra spaces and blank lines">
                <button
                  type="button"
                  onClick={applyCleanSpaces}
                  className="px-3 py-2 text-xs font-medium text-left rounded-lg bg-surface-elevated hover:bg-primary-500/10 hover:text-primary-400 border border-border-subtle transition-all flex items-center gap-2"
                >
                  <span><Icon as={Eraser} /></span>
                  <span>Clean Spaces</span>
                </button>
              </Tooltip>

              <Tooltip content="Remove HTML tags and keep the line breaks">
                <button
                  type="button"
                  onClick={applyStripHtml}
                  className="px-3 py-2 text-xs font-medium text-left rounded-lg bg-surface-elevated hover:bg-primary-500/10 hover:text-primary-400 border border-border-subtle transition-all flex items-center gap-2"
                >
                  <span><Icon as={Tag} /></span>
                  <span>Strip HTML</span>
                </button>
              </Tooltip>

              <Tooltip content="Turn HTML tables into Markdown tables">
                <button
                  type="button"
                  onClick={applyTableToMarkdown}
                  className="px-3 py-2 text-xs font-medium text-left rounded-lg bg-surface-elevated hover:bg-primary-500/10 hover:text-primary-400 border border-border-subtle transition-all flex items-center gap-2"
                >
                  <span><Icon as={BarChart3} /></span>
                  <span>Table to Markdown</span>
                </button>
              </Tooltip>

              <Tooltip content="Keep only the links, one per line, no repeats">
                <button
                  type="button"
                  onClick={applyExtractUrls}
                  className="px-3 py-2 text-xs font-medium text-left rounded-lg bg-surface-elevated hover:bg-primary-500/10 hover:text-primary-400 border border-border-subtle transition-all flex items-center gap-2"
                >
                  <span><Icon as={Link} /></span>
                  <span>Extract URLs</span>
                </button>
              </Tooltip>

              <Tooltip content="Keep only the email addresses, one per line, no repeats">
                <button
                  type="button"
                  onClick={applyExtractEmails}
                  className="px-3 py-2 text-xs font-medium text-left rounded-lg bg-surface-elevated hover:bg-primary-500/10 hover:text-primary-400 border border-border-subtle transition-all flex items-center gap-2"
                >
                  <span><Icon as={Mail} /></span>
                  <span>Extract Emails</span>
                </button>
              </Tooltip>

              <Tooltip content="Capitalize the first letter of each word">
                <button
                  type="button"
                  onClick={applyCapWords}
                  className="px-3 py-2 text-xs font-medium text-left rounded-lg bg-surface-elevated hover:bg-primary-500/10 hover:text-primary-400 border border-border-subtle transition-all flex items-center gap-2"
                >
                  <span><Icon as={CaseSensitive} /></span>
                  <span>Capitalize Words</span>
                </button>
              </Tooltip>

              <Tooltip content="Swap lowercase and uppercase">
                <button
                  type="button"
                  onClick={applyInverseCase}
                  className="px-3 py-2 text-xs font-medium text-left rounded-lg bg-surface-elevated hover:bg-primary-500/10 hover:text-primary-400 border border-border-subtle transition-all flex items-center gap-2"
                >
                  <span><Icon as={RefreshCw} /></span>
                  <span>Swap / Inverse Case</span>
                </button>
              </Tooltip>

              <Tooltip content="Remove repeated lines, keep the order">
                <button
                  type="button"
                  onClick={applyDedupLines}
                  className="px-3 py-2 text-xs font-medium text-left rounded-lg bg-surface-elevated hover:bg-primary-500/10 hover:text-primary-400 border border-border-subtle transition-all flex items-center gap-2"
                >
                  <span><Icon as={Files} /></span>
                  <span>Dedup Lines</span>
                </button>
              </Tooltip>

              <Tooltip content="Sort lines A to Z">
                <button
                  type="button"
                  onClick={() => applySortLines(false)}
                  className="px-3 py-2 text-xs font-medium text-left rounded-lg bg-surface-elevated hover:bg-primary-500/10 hover:text-primary-400 border border-border-subtle transition-all flex items-center gap-2"
                >
                  <span><Icon as={Signal} /></span>
                  <span>Sort Lines (A-Z)</span>
                </button>
              </Tooltip>

              <Tooltip content="Indent JSON so it is readable">
                <button
                  type="button"
                  onClick={applyJsonPrettify}
                  className="px-3 py-2 text-xs font-medium text-left rounded-lg bg-surface-elevated hover:bg-primary-500/10 hover:text-primary-400 border border-border-subtle transition-all flex items-center gap-2"
                >
                  <span><Icon as={Sparkles} /></span>
                  <span>Prettify JSON</span>
                </button>
              </Tooltip>

              <Tooltip content="Put JSON on one line">
                <button
                  type="button"
                  onClick={applyJsonMinify}
                  className="px-3 py-2 text-xs font-medium text-left rounded-lg bg-surface-elevated hover:bg-primary-500/10 hover:text-primary-400 border border-border-subtle transition-all flex items-center gap-2"
                >
                  <span><Icon as={Package} /></span>
                  <span>Minify JSON</span>
                </button>
              </Tooltip>

              <Tooltip content="Encode the text for use in a URL">
                <button
                  type="button"
                  onClick={applyUrlEncode}
                  className="px-3 py-2 text-xs font-medium text-left rounded-lg bg-surface-elevated hover:bg-primary-500/10 hover:text-primary-400 border border-border-subtle transition-all flex items-center gap-2"
                >
                  <span><Icon as={Link} /></span>
                  <span>URL Encode</span>
                </button>
              </Tooltip>

              <Tooltip content="Decode URL-encoded text">
                <button
                  type="button"
                  onClick={applyUrlDecode}
                  className="px-3 py-2 text-xs font-medium text-left rounded-lg bg-surface-elevated hover:bg-primary-500/10 hover:text-primary-400 border border-border-subtle transition-all flex items-center gap-2"
                >
                  <span><Icon as={LockOpen} /></span>
                  <span>URL Decode</span>
                </button>
              </Tooltip>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between px-6 py-4 border-t border-border-subtle bg-surface-elevated/40 gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="px-3.5 py-1.5 text-xs font-medium rounded-xl bg-canvas hover:bg-surface-elevated text-primary border border-border-subtle transition-all flex items-center gap-1.5"
            >
              <span><Icon as={Clipboard} /></span>
              <span>Copy</span>
            </button>

            <button
              type="button"
              onClick={handlePushQueue}
              className="px-3.5 py-1.5 text-xs font-medium rounded-xl bg-primary-600/10 text-primary-400 hover:bg-primary-600/20 border border-primary-500/20 transition-all flex items-center gap-1.5"
            >
              <span><Icon as={Inbox} /></span>
              <span>Push to Clip Queue</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-xl text-secondary hover:text-primary hover:bg-surface-elevated transition-colors"
            >
              Cancel
            </button>

            {onApplyTransform && (
              <button
                type="button"
                onClick={handleApply}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-primary-600 hover:bg-primary-500 text-white shadow-sm transition-all"
              >
                Apply Transform
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
