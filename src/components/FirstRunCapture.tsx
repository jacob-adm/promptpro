import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/tauri';
import { toast } from 'sonner';
import type { CaptureSettings } from '../pages/InboxPage';

/**
 * Asks once, on a new install, whether to capture copied text. Nothing is captured until this is
 * answered: a new install starts with capture paused and pictures off.
 */
export function FirstRunCapture() {
  const [settings, setSettings] = useState<CaptureSettings | null>(null);
  const [pictures, setPictures] = useState(false);

  useEffect(() => {
    invoke<CaptureSettings>('get_capture_settings')
      .then(s => { if (!s.asked) setSettings(s); })
      .catch(() => {});
  }, []);

  if (!settings) return null;

  const answer = async (on: boolean) => {
    const next = { ...settings, asked: true, paused: !on, captureImages: on && pictures };
    try {
      await invoke('set_capture_settings', { settings: next });
      setSettings(null);
      // Closing the card is the confirmation for "on"; "off" says where to change it later.
      if (!on) toast('Clipboard capture is off. Turn it on from the Inbox.');
    } catch (e) {
      toast.error(`Could not save the capture setting: ${e}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      role="dialog" aria-modal="true" aria-labelledby="first-run-capture-title">
      <div className="w-full max-w-lg bg-surface border border-border-subtle rounded-2xl shadow-elevated p-6 space-y-4">
        <h2 id="first-run-capture-title" className="text-lg font-semibold text-primary">Keep what you copy?</h2>
        <p className="text-sm text-secondary">
          PromptPro can keep the text you copy in its Inbox, so you can reuse it in prompts. It is off until you turn it on.
        </p>
        <ul className="text-sm text-secondary list-disc pl-5 space-y-1">
          <li>Skipped: anything copied while a password manager is in front, anything a password manager marks as private,
            and text that looks like a key, password or card number.</li>
          <li>Stored: in a database in PromptPro&apos;s data folder on this computer. PromptPro does not encrypt it.</li>
        </ul>
        <label className="flex items-center gap-2 text-sm text-secondary">
          <input type="checkbox" checked={pictures} onChange={e => setPictures(e.target.checked)} />
          Also keep pictures you copy
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={() => answer(false)}
            className="px-3 py-1.5 rounded-lg text-sm font-medium border border-border text-secondary hover:text-primary">
            Not now
          </button>
          <button type="button" onClick={() => answer(true)} autoFocus
            className="px-3 py-1.5 rounded-lg text-sm font-medium bg-primary-500 text-white hover:bg-primary-600">
            Turn on capture
          </button>
        </div>
      </div>
    </div>
  );
}
