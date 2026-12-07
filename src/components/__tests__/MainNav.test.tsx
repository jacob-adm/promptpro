import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { readFileSync } from 'node:fs'
import { DesktopNav, MobileNav, MORE, PRIMARY } from '../MainNav'

const routed = [...readFileSync('src/App.tsx', 'utf8').matchAll(/<Route path="([^"]+)"/g)].map(m => m[1])

describe('main navigation', () => {
  it('lists every routed page exactly once', () => {
    expect([...PRIMARY, ...MORE].map(i => i.to).sort()).toEqual([...routed].sort())
  })

  it('desktop shows four links and the rest under More', () => {
    render(<MemoryRouter><DesktopNav /></MemoryRouter>)
    expect(screen.getAllByRole('link')).toHaveLength(PRIMARY.length)
    fireEvent.click(screen.getByRole('button', { name: /More/ }))
    expect(screen.getAllByRole('link')).toHaveLength(PRIMARY.length + MORE.length)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.getAllByRole('link')).toHaveLength(PRIMARY.length)
  })

  it('phone menu button reveals every page', () => {
    render(<MemoryRouter><MobileNav /></MemoryRouter>)
    expect(screen.queryAllByRole('link')).toHaveLength(0)
    const button = screen.getByRole('button', { name: 'Menu' })
    fireEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getAllByRole('link')).toHaveLength(PRIMARY.length + MORE.length)
  })

  it('phone menu closes when the page already shown is picked', () => {
    render(<MemoryRouter initialEntries={['/']}><MobileNav /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }))
    fireEvent.click(screen.getByRole('link', { name: PRIMARY[0].label }))
    expect(screen.queryAllByRole('link')).toHaveLength(0)
  })

  it('More menu closes when the page already shown is picked', () => {
    render(<MemoryRouter initialEntries={[MORE[0].to]}><DesktopNav /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: /More/ }))
    fireEvent.click(screen.getByRole('link', { name: MORE[0].label }))
    expect(screen.getAllByRole('link')).toHaveLength(PRIMARY.length)
  })
})
