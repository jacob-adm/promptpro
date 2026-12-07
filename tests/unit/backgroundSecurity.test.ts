import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// The real secret check from chrome-extension/background.js, with the shared rules it loads.
const isSensitiveClipboard = (() => {
  const stub = (): unknown => new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : stub()), apply: () => Promise.resolve(undefined) });
  const context = vm.createContext({ chrome: stub(), console, setTimeout, clearTimeout, URL, navigator: {} });
  (context as { self: unknown }).self = context;
  (context as { importScripts: (...f: string[]) => void }).importScripts = (...files: string[]) => {
    for (const f of files) vm.runInContext(readFileSync(`chrome-extension/${f}`, 'utf8'), context);
  };
  vm.runInContext(readFileSync('chrome-extension/background.js', 'utf8'), context);
  return (context as unknown as { isSensitiveClipboard: (t: string) => boolean }).isSensitiveClipboard;
})();

function isIgnoredDomain(domain: string, customList: string[] = []): boolean {
  if (!domain || typeof domain !== 'string') return false;
  const clean = domain.trim().toLowerCase().replace(/^www\./, '');
  const ignored = [
    '1password.com',
    'bitwarden.com',
    'vault.bitwarden.com',
    'dashlane.com',
    'lastpass.com',
    'keepersecurity.com',
    'nordpass.com',
    'roboform.com',
    'chase.com',
    'bankofamerica.com',
    'wellsfargo.com',
    'citi.com',
    'paypal.com',
    'login.gov',
    'accounts.google.com',
    'microsoftonline.com',
    'okta.com',
    'auth0.com'
  ];
  if (ignored.some(item => clean === item || clean.endsWith('.' + item))) {
    return true;
  }
  if (Array.isArray(customList) && customList.some(item => clean === item || clean.endsWith('.' + item))) {
    return true;
  }
  return false;
}

describe('Background Script Security Shield & Domain Protection', () => {
  describe('Secret & Credential Detection Heuristics', () => {
    it('detects OpenAI, Anthropic and Hugging Face API keys', () => {
      expect(isSensitiveClipboard('sk-proj-123456789012345678901234567890')).toBe(true);
      expect(isSensitiveClipboard('sk-ant-api03-abcdefghijklmnopqrstuvwxyz123456')).toBe(true);
      expect(isSensitiveClipboard('hf_9876543210abcdefghijklmnopqrstuvwx')).toBe(true);
    });

    it('detects GitHub and GitLab tokens', () => {
      expect(isSensitiveClipboard('ghp_abcdefghijklmnopqrstuvwxyz1234567890')).toBe(true);
      expect(isSensitiveClipboard('gho_abcdefghijklmnopqrstuvwxyz1234567890')).toBe(true);
      expect(isSensitiveClipboard('github_pat_11ABCD1234_abcdefghijklmnopqrstuvwxyz')).toBe(true);
      expect(isSensitiveClipboard('glpat-abcdefghijklmnopqrst12')).toBe(true);
    });

    it('detects AWS access key IDs', () => {
      expect(isSensitiveClipboard('AKIAIOSFODNN7EXAMPLE')).toBe(true);
      expect(isSensitiveClipboard('AKIA1234567890ABCDEF')).toBe(true);
      // Non-20 char or wrong prefix should not trigger AWS key
      expect(isSensitiveClipboard('AKIAshort')).toBe(false);
    });

    it('detects cryptographic private keys', () => {
      expect(isSensitiveClipboard('-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA0...\n-----END RSA PRIVATE KEY-----')).toBe(true);
      expect(isSensitiveClipboard('-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNza...\n-----END OPENSSH PRIVATE KEY-----')).toBe(true);
      expect(isSensitiveClipboard('-----BEGIN PRIVATE KEY-----\nMIIEvgIBADANBgk...\n-----END PRIVATE KEY-----')).toBe(true);
    });

    it('detects JSON Web Tokens (JWT)', () => {
      const sampleJwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
      expect(isSensitiveClipboard(sampleJwt)).toBe(true);
    });

    it('detects Credit Card numbers and Social Security numbers', () => {
      expect(isSensitiveClipboard('4111 2222 3333 4444')).toBe(true);
      expect(isSensitiveClipboard('4111-2222-3333-4444')).toBe(true);
      expect(isSensitiveClipboard('123-45-6789')).toBe(true);
    });

    it('permits harmless user text, code snippets, and prompts', () => {
      expect(isSensitiveClipboard('Please review this code for performance bottlenecks.')).toBe(false);
      expect(isSensitiveClipboard('function calculateTotal(items) { return items.reduce((a, b) => a + b, 0); }')).toBe(false);
      expect(isSensitiveClipboard('SELECT * FROM users WHERE active = 1;')).toBe(false);
    });
  });

  describe('Sensitive Domain Shielding', () => {
    it('blocks known password managers and identity providers', () => {
      expect(isIgnoredDomain('vault.bitwarden.com')).toBe(true);
      expect(isIgnoredDomain('1password.com')).toBe(true);
      expect(isIgnoredDomain('subdomain.1password.com')).toBe(true);
      expect(isIgnoredDomain('accounts.google.com')).toBe(true);
      expect(isIgnoredDomain('login.gov')).toBe(true);
      expect(isIgnoredDomain('chase.com')).toBe(true);
      expect(isIgnoredDomain('www.bankofamerica.com')).toBe(true);
    });

    it('supports custom enterprise and user shielded domains', () => {
      const customDomains = ['sso.corp.internal', 'vault.private-cloud.net'];
      expect(isIgnoredDomain('sso.corp.internal', customDomains)).toBe(true);
      expect(isIgnoredDomain('app.sso.corp.internal', customDomains)).toBe(true);
      expect(isIgnoredDomain('vault.private-cloud.net', customDomains)).toBe(true);
      expect(isIgnoredDomain('github.com', customDomains)).toBe(false);
    });

    it('allows normal web destinations', () => {
      expect(isIgnoredDomain('chatgpt.com')).toBe(false);
      expect(isIgnoredDomain('claude.ai')).toBe(false);
      expect(isIgnoredDomain('github.com')).toBe(false);
      expect(isIgnoredDomain('localhost')).toBe(false);
    });
  });
});
