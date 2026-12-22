import React, { useState } from 'react';
import { useSecurityStore } from '../state/securityStore';
import { Check, Lock, Shield, TriangleAlert, Zap } from 'lucide-react';
import { Icon } from '../components/Icon';

export const SecurityAuditPage: React.FC = () => {
  const { scanForSecrets } = useSecurityStore();

  const [secretTestText, setSecretTestText] = useState('Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test');
  const secretIssues = scanForSecrets(secretTestText);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
      {/* Page Header */}
      <div className="mb-8">
        <div className="flex items-center gap-2.5 mb-1.5">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center text-lg border border-emerald-500/20">
            <Icon as={Shield} />
          </div>
          <h1 className="text-2xl font-bold text-primary">Privacy</h1>
        </div>
        <p className="text-sm text-secondary">
          What PromptPro stores, where it keeps it, and what it never captures.
        </p>
      </div>

      {/* Core Hardlines Guarantee Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-8">
        <div className="p-5 bg-surface rounded-xl border border-border-subtle shadow-elevated relative overflow-hidden">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center mb-3 text-sm font-bold">
            <Icon as={Check} />
          </div>
          <h3 className="text-sm font-semibold text-primary mb-1">No telemetry</h3>
          <p className="text-xs text-secondary leading-relaxed">
            PromptPro has no analytics or tracking. The app makes no network requests. Prompts leave this computer only if you send them to a model elsewhere from the command line.
          </p>
          <div className="mt-3 flex items-center gap-1.5 text-[11px] font-mono text-emerald-400">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            <span>Offline</span>
          </div>
        </div>

        <div className="p-5 bg-surface rounded-xl border border-border-subtle shadow-elevated relative overflow-hidden">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center mb-3 text-sm font-bold">
            <Icon as={Lock} />
          </div>
          <h3 className="text-sm font-semibold text-primary mb-1">Stored on this computer</h3>
          <p className="text-xs text-secondary leading-relaxed">
            Prompts and clips are kept in a SQLite database in your data folder, protected by your account&apos;s file permissions. PromptPro does not encrypt it: turn on FileVault, BitLocker or LUKS to encrypt your disk.
          </p>
          <div className="mt-3 flex items-center gap-1.5 text-[11px] font-mono text-amber-400">
            <span className="w-2 h-2 rounded-full bg-amber-500" />
            <span>Not encrypted by PromptPro</span>
          </div>
        </div>

        <div className="p-5 bg-surface rounded-xl border border-border-subtle shadow-elevated relative overflow-hidden">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center mb-3 text-sm font-bold">
            <Icon as={Zap} />
          </div>
          <h3 className="text-sm font-semibold text-primary mb-1">Chrome extension link</h3>
          <p className="text-xs text-secondary leading-relaxed">
            The extension can use this library through a small helper program on this computer, with no network involved. PromptPro registers the helper with Chrome, Chromium, Brave and Edge each time it starts.
          </p>
          <div className="mt-3 flex items-center gap-1.5 text-[11px] font-mono text-emerald-400">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            <span>Set up on start</span>
          </div>
        </div>
      </div>

      {/* Secret check */}
      <div>
          <div className="p-6 bg-surface rounded-xl border border-border-subtle shadow-elevated">
            <h2 className="text-base font-semibold text-primary mb-1">Secret check</h2>
            <p className="text-xs text-secondary mb-4 leading-relaxed">
              Paste text to see what PromptPro flags as a possible secret, such as an API key or token. The prompt editor and the Text inspector show the same warning.
            </p>

            <div className="space-y-3">
              <div>
                <label htmlFor="secret-test-text" className="block text-xs font-semibold text-secondary mb-1">
                  Text to check
                </label>
                <textarea
                  id="secret-test-text"
                  value={secretTestText}
                  onChange={(e) => setSecretTestText(e.target.value)}
                  rows={4}
                  className="w-full p-2.5 bg-canvas text-xs font-mono text-primary rounded-lg border border-border-subtle outline-none focus:border-primary-500"
                />
              </div>

              {/* Detected issues */}
              <div>
                <span className="block text-xs font-semibold text-secondary mb-1.5">
                  Result
                </span>
                {secretIssues.length === 0 ? (
                  <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-lg text-xs text-emerald-400 flex items-center gap-2">
                    <span><Icon as={Check} /></span>
                    <span>No secrets found.</span>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {secretIssues.map((issue, idx) => (
                      <div key={idx} className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-lg text-xs">
                        <div className="font-semibold text-rose-400 mb-0.5">
                          <Icon as={TriangleAlert} /> {issue.type}
                        </div>
                        <div className="text-secondary">{issue.description}</div>
                        <code className="block mt-1 font-mono text-[10px] text-rose-300 bg-surface p-1 rounded">
                          Matched: {issue.snippet}
                        </code>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
      </div>
    </div>
  );
};
