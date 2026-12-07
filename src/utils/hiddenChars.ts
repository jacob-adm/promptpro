// The app uses the same detector as the browser extension, so both find the same characters.
import '../../chrome-extension/hidden-chars.js'

export interface HiddenChar { index: number; length: number; code: string }

interface Detector {
  find(text: string): HiddenChar[]
  strip(text: string): string
  mark(text: string): string
}

const detector = (globalThis as unknown as { PromptProHidden: Detector }).PromptProHidden

export const findHidden = (text: string): HiddenChar[] => detector.find(text)
export const stripHidden = (text: string): string => detector.strip(text)
export const markHidden = (text: string): string => detector.mark(text)
