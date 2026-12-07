import type { LucideIcon } from 'lucide-react'

/**
 * One icon from the app's SVG set. It takes the size of the surrounding text
 * and the current text colour, and is hidden from screen readers: give the
 * control a text label or an aria-label instead.
 */
export function Icon({ as: Svg, className = '' }: { as: LucideIcon; className?: string }) {
  return <Svg aria-hidden="true" className={`inline-block w-[1em] h-[1em] shrink-0 align-[-0.125em] ${className}`} />
}
