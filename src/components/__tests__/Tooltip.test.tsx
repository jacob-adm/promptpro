import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { HOVER_DELAY_MS, Tooltip } from '../Tooltip'
import { HelpTip } from '../HelpTip'
import { useTooltipStore } from '../../state/tooltipStore'

function renderToken() {
  return render(
    <Tooltip content="Press Tab twice in the target app">
      <button type="button">+ [TAB=2]</button>
    </Tooltip>,
  )
}

const button = () => screen.getByRole('button', { name: '+ [TAB=2]' })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  useTooltipStore.getState().setHoverOn(true)
})
afterEach(() => {
  vi.useRealTimers()
  localStorage.clear()
})

describe('a scroll while a tooltip is open', () => {
  const at = (top: number) => ({ top, bottom: top + 24, left: 100, right: 200, width: 100, height: 24, x: 100, y: top, toJSON() {} }) as DOMRect

  it('keeps a keyboard-focus tooltip, following its control, while the control is in view', () => {
    renderToken()
    const rect = vi.spyOn(button(), 'getBoundingClientRect').mockReturnValue(at(300))
    fireEvent.keyDown(document.body, { key: 'Tab' })
    act(() => button().focus())
    rect.mockReturnValue(at(120)) // focus scrolled the control up into view
    act(() => { fireEvent.scroll(window) })
    const tip = screen.getByRole('tooltip')
    expect(tip).toHaveTextContent('Press Tab twice in the target app')
    expect(tip.style.top).not.toBe('-9999px')

    rect.mockReturnValue(at(-200)) // scrolled out of the window
    act(() => { fireEvent.scroll(window) })
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('closes a hover tooltip', () => {
    act(() => { vi.advanceTimersByTime(1000) })
    renderToken()
    vi.spyOn(button(), 'getBoundingClientRect').mockReturnValue(at(300))
    fireEvent.mouseEnter(button())
    act(() => { vi.advanceTimersByTime(HOVER_DELAY_MS + 50) })
    expect(screen.getByRole('tooltip')).toBeInTheDocument()
    act(() => { fireEvent.scroll(window) })
    expect(screen.queryByRole('tooltip')).toBeNull()
  })
})

describe('AC-1 tooltip on keyboard focus', () => {
  it('shows at once on keyboard focus, is linked by aria-describedby, and Esc hides it', () => {
    renderToken()
    fireEvent.keyDown(document.body, { key: 'Tab' })
    act(() => button().focus())
    const tip = screen.getByRole('tooltip')
    expect(tip).toHaveTextContent('Press Tab twice in the target app')
    expect(button().getAttribute('aria-describedby')).toBe(tip.id)

    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.queryByRole('tooltip')).toBeNull()
    expect(button().hasAttribute('aria-describedby')).toBe(false)
  })

  it('shows on hover only after the delay', () => {
    act(() => { vi.advanceTimersByTime(1000) }) // the first tooltip in a while, so no warm start
    renderToken()
    fireEvent.mouseEnter(button())
    act(() => { vi.advanceTimersByTime(HOVER_DELAY_MS - 50) })
    expect(screen.queryByRole('tooltip')).toBeNull()
    act(() => { vi.advanceTimersByTime(100) })
    expect(screen.getByRole('tooltip')).toBeInTheDocument()
  })

  it('names an icon-only button with aria-label instead of describing it', () => {
    render(
      <Tooltip content="Close the editor without saving" isName>
        <button type="button"><svg /></button>
      </Tooltip>,
    )
    expect(screen.getByRole('button', { name: 'Close the editor without saving' })).toBeInTheDocument()
  })
})

describe('AC-2 hover switch off', () => {
  it('shows no hover tooltip, but the aria-label and the help popup still work', () => {
    useTooltipStore.getState().setHoverOn(false)
    expect(localStorage.getItem('promptpro-tooltips-hover')).toBe('off')
    render(
      <>
        <Tooltip content="Close the editor without saving" isName>
          <button type="button"><svg /></button>
        </Tooltip>
        <HelpTip topic="Variables and code">Each button inserts a token.</HelpTip>
      </>,
    )
    const close = screen.getByRole('button', { name: 'Close the editor without saving' })
    fireEvent.mouseEnter(close)
    act(() => { vi.advanceTimersByTime(HOVER_DELAY_MS * 3) })
    expect(screen.queryByRole('tooltip')).toBeNull()

    vi.useRealTimers()
    fireEvent.click(screen.getByRole('button', { name: 'Help: Variables and code' }))
    return screen.findByText('Each button inserts a token.')
  })
})

describe('AC-3 no click flash', () => {
  it('shows nothing for the focus a mouse click gives', () => {
    renderToken()
    fireEvent.pointerDown(button())
    fireEvent.mouseDown(button())
    act(() => button().focus())
    fireEvent.click(button())
    expect(screen.queryByRole('tooltip')).toBeNull()
  })
})

describe('HelpTip', () => {
  it('stays open until Esc', async () => {
    vi.useRealTimers()
    render(<HelpTip topic="Clip order">Oldest first gives the clip you added first.</HelpTip>)
    fireEvent.click(screen.getByRole('button', { name: 'Help: Clip order' }))
    expect(await screen.findByText('Oldest first gives the clip you added first.')).toBeInTheDocument()
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await vi.waitFor(() => expect(screen.queryByText('Oldest first gives the clip you added first.')).toBeNull())
  })
})

describe('AC-4 no native title regressions', () => {
  const script = resolve(__dirname, '../../../scripts/check-native-titles.mjs')
  function run(source: string, baseline: Record<string, number>) {
    const root = mkdtempSync(join(tmpdir(), 'titles-'))
    mkdirSync(join(root, 'src'))
    mkdirSync(join(root, 'scripts'))
    writeFileSync(join(root, 'src/View.tsx'), source)
    writeFileSync(join(root, 'scripts/native-titles-baseline.json'), JSON.stringify(baseline))
    return spawnSync(process.execPath, [script, '--root', root], { encoding: 'utf8' })
  }

  it('fails when a native title= is added', () => {
    const r = run('export const V = () => <button title="Delete">x</button>\n', {})
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('src/View.tsx: 1 native title=')
  })

  it('passes a component prop named title and titles already in the baseline', () => {
    const r = run('export const V = () => <><Section title="Sounds" /><span title="old">x</span></>\n', { 'src/View.tsx': 1 })
    expect(r.status).toBe(0)
  })
})
