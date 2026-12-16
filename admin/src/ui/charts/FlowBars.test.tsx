import { describe, test } from 'vitest'
import assert from 'node:assert/strict'
import { fireEvent, render, screen } from '@testing-library/react'
import { FlowBars } from './FlowBars'

const hours = Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, '0')}:00`)
const up = [5000, 8000, 12000]
const down = [2000, 0, 4000]
const money = (v: number) => `₹${v.toLocaleString('en-IN')}`

describe('FlowBars', () => {
  test('one slot per category, and each slot with money says both figures', () => {
    render(<FlowBars label="Money in and out by hour" categories={hours} up={up} down={down} format={money} />)
    const group = screen.getByRole('group', { name: 'Money in and out by hour' })
    assert.equal(group.querySelector('[class*="slots"]')!.children.length, 24)
    const slots = screen.getAllByRole('img')
    assert.equal(slots.length, 3, 'the hours still to come say nothing')
    assert.equal(slots[2].getAttribute('aria-label'), '02:00 · Deposits ₹12,000 · Withdrawals ₹4,000')
  })

  test('the arrow keys move along the slots and read them out', () => {
    const { container } = render(<FlowBars label="Flow" categories={hours} up={up} down={down} format={money} />)
    const group = screen.getByRole('group')
    assert.equal(group.getAttribute('tabindex'), '0')
    fireEvent.keyDown(group, { key: 'ArrowLeft' })
    assert.equal(container.querySelector('[aria-live="polite"]')!.textContent, '01:00 · Deposits ₹8,000 · Withdrawals ₹0')
    assert.match(container.textContent ?? '', /01:00Deposits ₹8,000/)
  })

  test('a quiet period draws the comparison as ghosts under its note', () => {
    const { container } = render(<FlowBars label="Flow" categories={hours} up={up} down={down} names={['Yesterday in', 'Yesterday out']} format={money} flatNote="No money in or out yet today" />)
    assert.ok(screen.getByText('No money in or out yet today'))
    assert.match(container.firstElementChild!.className, /ghost/)
    assert.equal(screen.getAllByRole('img')[0].getAttribute('aria-label'), '00:00 · Yesterday in ₹5,000 · Yesterday out ₹2,000')
  })
})
