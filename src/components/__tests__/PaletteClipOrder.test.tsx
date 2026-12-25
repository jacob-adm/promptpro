import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useSecurityStore } from '../../state/securityStore'
import { copyText } from '../../utils/clipboard'
import { CommandDeckOmnibar } from '../CommandDeckOmnibar'

vi.mock('../../utils/clipboard', () => ({ copyText: vi.fn(), readText: vi.fn() }))

describe('clips in the command palette', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = () => {}
    useSecurityStore.setState({ clipQueue: ['newest', 'oldest'], queueMode: 'FIFO' })
  })

  it('numbers them in paste order, as {{clip:1}} counts', () => {
    render(<CommandDeckOmnibar isOpen onClose={() => {}} />)
    const first = screen.getByText('Clip 1 in the queue • Press 1 to copy')
    expect(first.parentElement).toHaveTextContent('oldest')
    fireEvent.keyDown(window, { key: '1' })
    expect(copyText).toHaveBeenCalledWith('oldest')
  })
})
