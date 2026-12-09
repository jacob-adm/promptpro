import React, { cloneElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTooltipStore } from '../state/tooltipStore';

// One short line of help on a control. It shows on hover after a delay, and at once on keyboard focus.
// A focus that comes from a mouse click shows nothing. Esc, leaving, blur, scrolling and typing hide it.

export const HOVER_DELAY_MS = 600;
const WARM_MS = 300; // after one tooltip hides, the next shows without the delay
const LEAVE_GRACE_MS = 100; // time to move the pointer onto the tooltip itself (WCAG 1.4.13)
const GAP = 8;

let lastHiddenAt = -Infinity;
let keyboardLast = false;
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', () => { keyboardLast = true; }, true);
  window.addEventListener('pointerdown', () => { keyboardLast = false; }, true);
  window.addEventListener('mousedown', () => { keyboardLast = false; }, true);
}

type Props = {
  content: string;
  // The control has no visible text: the content also becomes its accessible name (aria-label).
  isName?: boolean;
  children: React.ReactElement;
};

type Place = { top: number; left: number; below: boolean; caret: number };

export const Tooltip: React.FC<Props> = ({ content, isName = false, children }) => {
  const id = useId();
  const hoverOn = useTooltipStore(s => s.hoverOn);
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<Place | null>(null);
  const anchor = useRef<HTMLElement | null>(null);
  const tip = useRef<HTMLDivElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  const clear = () => { if (timer.current) clearTimeout(timer.current); timer.current = undefined; };
  const show = useCallback(() => { clear(); setOpen(true); }, []);
  const hide = useCallback(() => {
    clear();
    setOpen(o => { if (o) lastHiddenAt = Date.now(); return false; });
  }, []);

  const onEnter = () => {
    if (!hoverOn) return;
    clear();
    if (Date.now() - lastHiddenAt < WARM_MS) show();
    else timer.current = setTimeout(show, HOVER_DELAY_MS);
  };
  const onLeave = () => { clear(); timer.current = setTimeout(hide, LEAVE_GRACE_MS); };
  const onFocus = () => { if (keyboardLast) show(); };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key !== 'Shift' && e.key !== 'Tab') hide(); };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', hide, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', hide, true);
    };
  }, [open, hide]);

  useEffect(() => clear, []);

  useLayoutEffect(() => {
    if (!open || !anchor.current) { setPlace(null); return; }
    const a = anchor.current.getBoundingClientRect();
    const t = tip.current?.getBoundingClientRect();
    const w = t?.width ?? 0;
    const h = t?.height ?? 0;
    const below = a.top - h - GAP < 0;
    const centre = a.left + a.width / 2;
    const left = Math.max(GAP, Math.min(centre - w / 2, window.innerWidth - w - GAP));
    setPlace({ top: below ? a.bottom + GAP : a.top - h - GAP, left, below, caret: centre - left });
  }, [open, content]);

  const child = children as React.ReactElement<Record<string, unknown>>;
  const call = (name: string, e: unknown) => {
    const f = child.props[name];
    if (typeof f === 'function') f(e);
  };
  const trigger = cloneElement(child, {
    ref: (node: HTMLElement | null) => {
      anchor.current = node;
      const own = (children as unknown as { ref?: React.Ref<HTMLElement> }).ref;
      if (typeof own === 'function') own(node);
      else if (own) (own as React.MutableRefObject<HTMLElement | null>).current = node;
    },
    onMouseEnter: (e: React.MouseEvent) => { call('onMouseEnter', e); onEnter(); },
    onMouseLeave: (e: React.MouseEvent) => { call('onMouseLeave', e); onLeave(); },
    onFocus: (e: React.FocusEvent) => { call('onFocus', e); onFocus(); },
    onBlur: (e: React.FocusEvent) => { call('onBlur', e); hide(); },
    ...(isName && !child.props['aria-label'] ? { 'aria-label': content } : {}),
    ...(open && !isName ? { 'aria-describedby': id } : {}),
  });

  return (
    <>
      {trigger}
      {open && createPortal(
        <div
          ref={tip}
          id={id}
          role="tooltip"
          onMouseEnter={clear}
          onMouseLeave={hide}
          style={{ position: 'fixed', top: place?.top ?? -9999, left: place?.left ?? -9999 }}
          className="z-[1000] max-w-xs px-2.5 py-1.5 rounded-md text-xs leading-snug text-primary bg-surface-elevated border border-border shadow-lg"
        >
          {content}
          <span
            aria-hidden="true"
            style={{ left: (place?.caret ?? 0) - 4 }}
            className={`absolute w-2 h-2 rotate-45 bg-surface-elevated border-border ${place?.below ? '-top-1 border-l border-t' : '-bottom-1 border-r border-b'}`}
          />
        </div>,
        document.body,
      )}
    </>
  );
};
