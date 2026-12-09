import { create } from 'zustand';

// "Show tooltips on hover" in Settings. Off hides tooltips that appear on hover only: tooltips on
// keyboard focus, help popups and accessible names stay, because the user asked for those.
const KEY = 'promptpro-tooltips-hover';

function initial(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch { /* best-effort: non-fatal */ }
  return true;
}

interface TooltipState {
  hoverOn: boolean;
  setHoverOn: (on: boolean) => void;
}

export const useTooltipStore = create<TooltipState>((set) => ({
  hoverOn: initial(),
  setHoverOn: (on) => {
    try {
      localStorage.setItem(KEY, on ? 'on' : 'off');
    } catch { /* best-effort: non-fatal */ }
    set({ hoverOn: on });
  },
}));
