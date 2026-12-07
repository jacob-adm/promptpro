import secretRules from '../shared/secretRules.json';

export interface SecretIssue {
  type: string;
  description: string;
  snippet: string;
}

const RULES = secretRules.rules.map((r) => ({
  type: r.type,
  re: new RegExp(r.pattern, 'ignoreCase' in r && r.ignoreCase ? 'i' : ''),
}));
const { minLength, maxLength } = secretRules.standalonePassword;

/** A clip that is one token mixing lower case, upper case, digits and symbols, such as a password. */
function looksLikeStandalonePassword(t: string): boolean {
  const n = [...t].length;
  if (n < minLength || n > maxLength || /\s/.test(t) || t.includes('://')) return false;
  if (t.includes('@') && (t.split('@').pop() ?? '').includes('.')) return false; // an email address
  return /\p{Ll}/u.test(t) && /\p{Lu}/u.test(t) && /[0-9]/.test(t) && /[^\p{L}\p{N}]/u.test(t);
}

/** Finds secrets anywhere in the text, with the same rules as the Rust detector. */
export function scanForSecrets(text: string): SecretIssue[] {
  if (!text) return [];
  const t = text.trim();
  const issues: SecretIssue[] = [];
  for (const { type, re } of RULES) {
    const m = re.exec(t);
    if (m) issues.push({ type, description: `Detected ${type}.`, snippet: m[0].substring(0, 8) + '...' });
  }
  if (looksLikeStandalonePassword(t)) {
    issues.push({ type: 'Password', description: 'Detected a password-like value.', snippet: t.substring(0, 2) + '...' });
  }
  return issues;
}
