import { test, describe } from 'vitest'
import assert from 'node:assert/strict'
import { render, screen } from '@testing-library/react'
import { ChartTip } from './ChartTip'
import styles from './ChartTip.module.css'

describe('ChartTip', () => {
  test('is a polite live label placed at its point', () => {
    render(<ChartTip x={40} y={12}>₹48,400</ChartTip>)
    const tip = screen.getByText('₹48,400')
    assert.equal(tip.getAttribute('aria-live'), 'polite')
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
})
