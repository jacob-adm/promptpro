import { useEffect, useRef, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'

export interface NavItem { to: string; label: string }

/** The pages people use every day, always visible on wide windows. */
export const PRIMARY: NavItem[] = [
  { to: '/', label: 'Prompts' },
  { to: '/inbox', label: 'Inbox' },
  { to: '/queue', label: 'Clip queue' },
  { to: '/settings', label: 'Settings' },
]

/** Occasional tools, under "More" on wide windows. */
export const MORE: NavItem[] = [
  { to: '/inspector', label: 'Text inspector' },
  { to: '/library', label: 'Libraries' },
  { to: '/experiments', label: 'A/B testing' },
  { to: '/security', label: 'Privacy' },
]

const link = ({ isActive }: { isActive: boolean }) =>
  `block whitespace-nowrap px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
    isActive ? 'bg-primary-500/10 text-primary-400' : 'text-secondary hover:text-primary hover:bg-surface-elevated'
  }`

/** Closes a popup on route change, Escape, or a click outside `ref`. */
function useDismiss(open: boolean, close: () => void, ref: React.RefObject<HTMLElement>) {
  const { pathname } = useLocation()
  useEffect(close, [pathname])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    const onClick = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && close()
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onClick)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onClick)
    }
  }, [open, close, ref])
}

/** Wide windows: four links plus a "More" menu. */
export function DesktopNav() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const { pathname } = useLocation()
  useDismiss(open, () => setOpen(false), ref)
  const moreActive = MORE.some(i => i.to === pathname)
  return (
    <nav className="hidden md:flex items-center gap-1" aria-label="Main">
      {PRIMARY.map(i => <NavLink key={i.to} to={i.to} end className={link}>{i.label}</NavLink>)}
      <div ref={ref} className="relative">
        <button
          type="button"
          aria-expanded={open}
          aria-controls="nav-more"
          onClick={() => setOpen(o => !o)}
          className={link({ isActive: moreActive })}
        >
          More ▾
        </button>
        {open && (
          <div id="nav-more" className="absolute left-0 mt-1 w-44 p-1 bg-surface border border-border-subtle rounded-xl shadow-elevated z-50">
            {MORE.map(i => <NavLink key={i.to} to={i.to} onClick={() => setOpen(false)} className={link}>{i.label}</NavLink>)}
          </div>
        )}
      </div>
    </nav>
  )
}

/** Narrow windows and phones: one menu button listing every page. */
export function MobileNav() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useDismiss(open, () => setOpen(false), ref)
  return (
    <div ref={ref} className="md:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="nav-mobile"
        aria-label="Menu"
        onClick={() => setOpen(o => !o)}
        className="p-2 rounded-xl bg-canvas hover:bg-surface-elevated text-secondary hover:text-primary border border-border-subtle"
      >
        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
          {open ? <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" /> : <path strokeLinecap="round" d="M4 7h16M4 12h16M4 17h16" />}
        </svg>
      </button>
      {open && (
        <nav id="nav-mobile" aria-label="Main" className="absolute left-0 right-0 top-full p-2 bg-surface border-b border-border-subtle shadow-elevated">
          {[...PRIMARY, ...MORE].map(i => <NavLink key={i.to} to={i.to} end onClick={() => setOpen(false)} className={l => `${link(l)} py-3`}>{i.label}</NavLink>)}
        </nav>
      )}
    </div>
  )
}
