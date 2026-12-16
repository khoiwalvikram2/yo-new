import { describe, test } from 'vitest'
import assert from 'node:assert/strict'
import { fireEvent, render, screen } from '@testing-library/react'
import { BarList } from './BarList'

const rows = [
  { key: 'sports', label: 'Sports', value: 28900, sub: '70% of GGR' },
  { key: 'casino', label: 'Casino', value: -1200 },
]
const money = (v: number) => `${v < 0 ? '−' : ''}₹${Math.abs(v).toLocaleString('en-IN')}`

describe('BarList', () => {
  test('rows are buttons when they open something, and say which', () => {
    const opened: string[] = []
    render(<BarList label="GGR by product" rows={rows} format={money} onOpen={(k) => opened.push(k)} />)
    const buttons = screen.getAllByRole('button')
    assert.equal(buttons.length, 2)
    fireEvent.click(screen.getByRole('button', { name: /Casino/ }))
    assert.deepEqual(opened, ['casino'])
    assert.ok(screen.getByText('70% of GGR'))
  })

  test('without onOpen the rows are plain, and a negative value is drawn as money out', () => {
    const { container } = render(<BarList label="GGR by product" rows={rows} format={money} />)
    assert.ok(!screen.queryByRole('button'))
    assert.ok(screen.getByText('−₹1,200'))
    const bars = container.querySelectorAll('i')
    assert.equal(bars[0].getAttribute('style'), 'width: 100%;')
    assert.match(bars[1].className, /neg/)
  })
})
