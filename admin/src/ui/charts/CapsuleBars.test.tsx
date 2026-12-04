import { test, describe } from 'vitest'
import assert from 'node:assert/strict'
import { fireEvent, render, screen } from '@testing-library/react'
import { CapsuleBars } from './CapsuleBars'
import styles from './CapsuleBars.module.css'

const bars = () => <CapsuleBars label="Players online" values={[5100, 4600, 6200, 8410]} tip={(i) => `bar ${i}`} />
const flags = (container: HTMLElement, cls: string) => [...container.querySelectorAll(`.${styles.bar}`)].map((b) => b.classList.contains(cls))

describe('CapsuleBars', () => {
  test('the latest bar is the highlighted one', () => {
    const { container } = render(bars())
    assert.deepEqual(flags(container, styles.on), [false, false, false, true])
  })

  test('arrow keys pick a bar, which turns ink and shows its label', () => {
    const { container } = render(bars())
    const group = screen.getByRole('group', { name: 'Players online' })
    assert.equal(group.getAttribute('tabindex'), '0')
    assert.equal(screen.queryByText('bar 2'), null)
    fireEvent.keyDown(group, { key: 'ArrowLeft' })
    assert.deepEqual(flags(container, styles.sel), [false, false, true, false])
    assert.ok(screen.getByText('bar 2'))
  })

  test('bars are as tall as their share of the largest', () => {
    const { container } = render(<CapsuleBars label="Online" values={[50, 100]} tip={() => ''} />)
    const heights = [...container.querySelectorAll<HTMLElement>(`.${styles.bar}`)].map((b) => parseFloat(b.style.height))
    assert.ok(Math.abs(heights[0] * 2 - heights[1]) < 0.01)
  })
})
