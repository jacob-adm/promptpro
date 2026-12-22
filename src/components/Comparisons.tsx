import React, { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/tauri';
import { toast } from 'sonner';

interface Round {
  input: string;
  top: string;
  below: string;
  chosen: '1' | '2' | '=' | null;
  /** The prompt that wrote the answer on top; known only once every input has a pick. */
  topBy: 'A' | 'B' | null;
}

export interface Comparison {
  id: string;
  createdAt: string;
  model: string;
  prompts: [string, string];
  rounds: Round[];
  outcome: { picked: [number, number]; same: number; conclusion: string } | null;
}

const button = 'rounded-md border border-border-subtle bg-canvas px-3 py-2 text-sm text-primary hover:bg-surface focus:outline-none focus:ring-2 focus:ring-primary-500 disabled:cursor-not-allowed disabled:opacity-50';

const Answer: React.FC<{ title: string; text: string; chosen: boolean }> = ({ title, text, chosen }) => (
  <section aria-label={title} className={`rounded-lg border bg-canvas p-4 ${chosen ? 'border-primary-500' : 'border-border-subtle'}`}>
    <h4 className="mb-2 text-sm font-medium text-primary">{title}{chosen && ' (your pick)'}</h4>
    <div className="max-h-96 overflow-auto whitespace-pre-wrap break-words text-sm text-primary" tabIndex={0}>{text}</div>
  </section>
);

/** Answers saved by `promptpro compare --save`: picked blind here, then the result. */
export const Comparisons: React.FC = () => {
  const [comparisons, setComparisons] = useState<Comparison[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const [deleting, setDeleting] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const all = await invoke<Comparison[]>('get_comparisons');
      setComparisons(all);
      return all;
    } catch {
      toast.error('Failed to load comparisons');
      return [];
    }
  }, []);

  // The command line saves comparisons while the app is open; switching to the window shows them.
  useEffect(() => {
    load();
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, [load]);

  const open = comparisons.find((c) => c.id === openId);

  const show = (c: Comparison) => {
    setOpenId(c.id === openId ? null : c.id);
    setAt(Math.max(0, c.rounds.findIndex((r) => r.chosen === null)));
    setDeleting(false);
  };

  const pick = async (c: Comparison, choice: string) => {
    setSaving(true);
    try {
      await invoke('choose_comparison_answer', { id: c.id, round: at, choice });
      const now = (await load()).find((x) => x.id === c.id);
      const next = now?.rounds.findIndex((r) => r.chosen === null) ?? -1;
      setAt(next === -1 ? 0 : next);
    } catch (error) {
      toast.error(`Your pick was not saved: ${error}`);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (c: Comparison) => {
    try {
      await invoke('delete_comparison', { id: c.id });
      setOpenId(null);
      await load();
    } catch {
      toast.error('Failed to delete the comparison');
    }
  };

  const round = open?.rounds[at];
  const name = (by: 'A' | 'B') => `Prompt ${by}`;

  return (
    <div className="rounded-lg border border-border-subtle bg-surface shadow">
      <div className="border-b border-border-subtle p-4">
        <h2 className="text-lg font-medium text-primary">Comparisons</h2>
        <p className="mt-1 text-sm text-secondary">Pick the better answers without being told which prompt wrote them.</p>
      </div>
      <div className="space-y-4 p-4">
        {comparisons.length === 0 && (
          <p className="text-sm text-secondary">
            No comparisons yet. In a terminal, run <code>promptpro-cli compare</code> with <code>--save</code> to get answers from a model.
          </p>
        )}
        <ul className="space-y-2">
          {comparisons.map((c) => {
            const picked = c.rounds.filter((r) => r.chosen !== null).length;
            return (
              <li key={c.id}>
                <button type="button" aria-expanded={c.id === openId} onClick={() => show(c)} className={`${button} w-full text-left`}>
                  <span className="block break-words font-medium">{c.prompts.join(' or ')}</span>
                  <span className="block text-xs text-secondary">
                    {c.model}, {new Date(c.createdAt).toLocaleString()}, {c.outcome ? 'finished' : `${picked} of ${c.rounds.length} picked`}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        {open && round && (
          <div className="space-y-4 border-t border-border-subtle pt-4">
            {open.outcome && (
              <div role="status" className="rounded-lg bg-canvas p-4 text-sm text-primary">
                {open.prompts.map((title, i) => (
                  <p key={i} className="break-words">Prompt {'AB'[i]}, picked {open.outcome!.picked[i]} of {open.rounds.length}: {title}</p>
                ))}
                {open.outcome.same > 0 && <p>No difference: {open.outcome.same}</p>}
                <p className="mt-2 font-medium">{open.outcome.conclusion}</p>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <h3 className="break-words text-sm font-medium text-primary">Input {at + 1} of {open.rounds.length}: {round.input}</h3>
              <div className="flex gap-2">
                <button type="button" className={button} disabled={at === 0} onClick={() => setAt(at - 1)}>Previous</button>
                <button type="button" className={button} disabled={at === open.rounds.length - 1} onClick={() => setAt(at + 1)}>Next</button>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Answer title={round.topBy ? name(round.topBy) : 'Answer 1'} text={round.top} chosen={round.chosen === '1'} />
              <Answer title={round.topBy ? name(round.topBy === 'A' ? 'B' : 'A') : 'Answer 2'} text={round.below} chosen={round.chosen === '2'} />
            </div>
            {!open.outcome && (
              <div className="flex flex-wrap gap-2">
                <button type="button" className={button} disabled={saving} onClick={() => pick(open, '1')}>Answer 1 is better</button>
                <button type="button" className={button} disabled={saving} onClick={() => pick(open, '2')}>Answer 2 is better</button>
                <button type="button" className={button} disabled={saving} onClick={() => pick(open, '=')}>No difference</button>
              </div>
            )}
            {deleting ? (
              <div className="flex items-center gap-2 text-sm text-primary">
                Delete these answers and picks?
                <button type="button" className={button} onClick={() => remove(open)}>Yes, delete</button>
                <button type="button" className={button} onClick={() => setDeleting(false)}>Keep</button>
              </div>
            ) : (
              <button type="button" className={button} onClick={() => setDeleting(true)}>Delete comparison</button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
