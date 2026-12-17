import assert from 'node:assert/strict'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, test, vi } from 'vitest'
import { Donut, type DonutPart } from './Donut'

const parts: DonutPart[] = [
  { key: 'a', name: 'Sports', value: 600, color: 'var(--cat-1)' },
  { key: 'b', name: 'Casino', value: 400, color: 'var(--cat-2)' },
  { key: 'c', name: 'Matka', value: 0, color: 'var(--cat-3)' },
]
const fmt = (v: number) => `₹${v}`

describe('Donut', () => {
  test('one arc per part above zero; every part keeps its legend row with figure and share', () => {
    const { container } = render(<Donut label="GGR by product" parts={parts} format={fmt} center="₹1000" centerSub="GGR" />)
    assert.equal(container.querySelectorAll('circle[data-i]').length, 2)
    for (const [name, value, share] of [['Sports', '₹600', '60%'], ['Casino', '₹400', '40%'], ['Matka', '₹0', '0%']]) {
      const row = screen.getByText(name).closest('li')!
      assert.ok(row.textContent!.includes(value) && row.textContent!.includes(share), name)
    }
    screen.getByRole('group', { name: 'GGR by product: Sports ₹600, Casino ₹400, Matka ₹0. Left and right arrow keys read each part.' })
  })

  test('arrow keys read each drawn part aloud, skipping the empty one; the middle shows its share', () => {
    render(<Donut label="GGR by product" parts={parts} format={fmt} center="₹1000" centerSub="GGR" />)
    const ring = screen.getByRole('group')
    fireEvent.keyDown(ring, { key: 'ArrowRight' })
    screen.getByText('Sports: ₹600 · 60%')
    fireEvent.keyDown(ring, { key: 'ArrowRight' })
    screen.getByText('Casino: ₹400 · 40%')
    fireEvent.keyDown(ring, { key: 'ArrowRight' })
    screen.getByText('Casino: ₹400 · 40%')
  })

  test('a lone part fills the whole ring with no gap', () => {
    const { container } = render(<Donut label="x" parts={[parts[0]]} format={fmt} center="₹600" />)
    const arc = container.querySelector('circle[data-i]')!
    const [on, off] = arc.getAttribute('stroke-dasharray')!.split(' ').map(Number)
    assert.ok(on > 380 && off < 1)
  })

  test('with onOpen each legend row is a button for its part', () => {
    const open = vi.fn()
    render(<Donut label="x" parts={parts} format={fmt} center="₹1000" onOpen={open} />)
    fireEvent.click(screen.getByRole('button', { name: /Casino/ }))
    assert.deepEqual(open.mock.calls, [['b']])
  })
})
