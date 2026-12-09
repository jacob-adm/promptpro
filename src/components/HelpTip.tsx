import React from 'react';
import { Popover, PopoverButton, PopoverPanel } from '@headlessui/react';

// A "?" button that opens a short explanation. It opens on click or Enter and stays open until
// the close button, Esc or a click outside. The "Show tooltips on hover" setting does not affect it.

type Props = {
  topic: string; // names the button for screen readers: "Help: <topic>"
  children: React.ReactNode;
};

export const HelpTip: React.FC<Props> = ({ topic, children }) => (
  <Popover className="relative inline-flex">
    <PopoverButton
      aria-label={`Help: ${topic}`}
      className="inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-semibold text-secondary border border-border hover:text-primary hover:bg-surface-elevated focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
    >
      ?
    </PopoverButton>
    <PopoverPanel
      anchor={{ to: 'top', gap: 8 }}
      className="z-[1000] w-72 p-3 rounded-lg text-xs leading-relaxed text-primary bg-surface-elevated border border-border shadow-lg"
    >
      {({ close }) => (
        <div className="space-y-2">
          <div className="flex items-start justify-between gap-2">
            <p className="font-semibold">{topic}</p>
            <button type="button" aria-label="Close help" onClick={() => close()} className="w-6 h-6 -mt-1 -mr-1 rounded text-secondary hover:text-primary">×</button>
          </div>
          <div className="text-secondary">{children}</div>
        </div>
      )}
    </PopoverPanel>
  </Popover>
);
