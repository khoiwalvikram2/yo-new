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
    assert.ok(screen.getByText('bar 2', { selector: 'div[aria-hidden="true"]' }))
  })

  test('only a keyboard pick is read out', () => {
    const { container } = render(bars())
    const live = () => container.querySelector('[aria-live="polite"]')!.textContent
    fireEvent.pointerMove(screen.getByRole('group'))
    assert.equal(live(), '')
    fireEvent.keyDown(screen.getByRole('group'), { key: 'Escape' })
    fireEvent.keyDown(screen.getByRole('group'), { key: 'ArrowLeft' })
    assert.equal(live(), 'bar 2')
  })

  test('with no values it draws no bars and no label', () => {
    const { container } = render(<CapsuleBars label="Online" values={[]} tip={() => 'x'} />)
    assert.equal(container.querySelectorAll(`.${styles.bar}`).length, 0)
    assert.ok(!container.innerHTML.includes('NaN'))
  })

  test('bars are as tall as their share of the largest', () => {
    const { container } = render(<CapsuleBars label="Online" values={[50, 100]} tip={() => ''} />)
    const heights = [...container.querySelectorAll<HTMLElement>(`.${styles.bar}`)].map((b) => parseFloat(b.style.height))
    assert.ok(Math.abs(heights[0] * 2 - heights[1]) < 0.01)
  })

  describe('with losses', () => {
    const heights = (values: readonly number[]) => {
      const { container } = render(<CapsuleBars label="Net revenue" values={values} tip={(i) => `₹${values[i]}`} />)
      return [...container.querySelectorAll<HTMLElement>(`.${styles.bar}`)].map((b) => parseFloat(b.style.height))
    }

    test('an all-negative series draws no full-height bar, only the floor', () => {
      assert.deepEqual(heights([-5100, -4600, -6200, -8410]), [0, 0, 0, 0])
    })

    test('in a mixed series a loss draws at the floor and its tip keeps the sign', () => {
      const h = heights([5100, -4600, 6200, 0])
      assert.equal(h[1], 0)
      assert.equal(h[3], 0)
      assert.ok(h[0] > 0 && h[2] > h[0])
      fireEvent.keyDown(screen.getAllByRole('group').at(-1)!, { key: 'ArrowLeft' })
      fireEvent.keyDown(screen.getAllByRole('group').at(-1)!, { key: 'ArrowLeft' })
      assert.ok(screen.getByText('₹-4600', { selector: 'div[aria-hidden="true"]' }))
    })
  })
})

