import { test, describe } from 'vitest'
import assert from 'node:assert/strict'
import { render, screen } from '@testing-library/react'
import { ChartTip } from './ChartTip'
import styles from './ChartTip.module.css'

describe('ChartTip', () => {
  test('is a label placed at its point, hidden from assistive tech', () => {
    render(<ChartTip x={40} y={12}>₹48,400</ChartTip>)
    const tip = screen.getByText('₹48,400')
    assert.equal(tip.getAttribute('aria-hidden'), 'true')
    assert.equal(tip.style.left, '40px')
    assert.equal(tip.style.top, '12px')
    assert.ok(tip.classList.contains(styles.card))
    assert.ok(tip.classList.contains(styles.above))
  })

  test('sits beside the point on the side it is given, as the pill on the dark card', () => {
    render(<ChartTip x={40} y={12} side="right" tone="light">₹48,400</ChartTip>)
    const tip = screen.getByText('₹48,400')
    assert.ok(tip.classList.contains(styles.right))
    assert.ok(tip.classList.contains(styles.light))
  })

  test('only what it is told to say goes into its polite live region', () => {
    const { container, rerender } = render(<ChartTip x={0} y={0}>₹48,400</ChartTip>)
    const live = () => container.querySelector('[aria-live="polite"]')!
    assert.equal(live().textContent, '')
    assert.ok(live().classList.contains(styles.say))
    rerender(<ChartTip x={0} y={0} say="₹48,400 at 9 PM">₹48,400</ChartTip>)
    assert.equal(live().textContent, '₹48,400 at 9 PM')
  })
})
