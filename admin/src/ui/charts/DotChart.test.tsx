import { test, describe, vi } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { DotChart } from './DotChart'
import styles from './DotChart.module.css'

const HOURS = [3.1, 2.2, 1.4, 1, 0.8, 0.9, 1.6, 2.4, 3.2, 3.9, 4.4, 4.1, 4.6, 5.2, 5.6, 5.1, 5.9, 6.8, 8.2, 8.9, 9.4, 8.6, 6.1, 4.2]
const tip = (i: number, hovered: boolean) => `${hovered ? 'picked' : 'now'} ${i}`
const drawnTip = (text: string) => screen.getByText(text, { selector: 'div[aria-hidden="true"]' })
const chart = () => <DotChart label="Net revenue by hour" values={HOURS} current={21} highlightFrom={18} futureFaint tip={tip} />

describe('DotChart', () => {
  test('is a group named by its label that the keyboard can read', () => {
    render(chart())
    const group = screen.getByRole('group', { name: 'Net revenue by hour' })
    assert.equal(group.getAttribute('tabindex'), '0')
  })

  test('the tip shows the current value until a column is picked', () => {
    render(chart())
    assert.ok(drawnTip('now 21'))
    const group = screen.getByRole('group')
    fireEvent.keyDown(group, { key: 'ArrowLeft' })
    assert.ok(drawnTip('picked 20'))
    for (let i = 0; i < 3; i++) fireEvent.keyDown(group, { key: 'ArrowRight' })
    assert.ok(drawnTip('picked 21'), 'a later hour cannot be picked')
  })

  test('a data change and a pointer move say nothing; an arrow key does', () => {
    const { container, rerender } = render(chart())
    const live = () => container.querySelector('[aria-live="polite"]')!.textContent
    rerender(<DotChart label="Net revenue by hour" values={HOURS.map((v, i) => (i === 21 ? v + 1 : v))} current={21} highlightFrom={18} futureFaint tip={tip} />)
    assert.equal(live(), '')
    fireEvent.pointerMove(screen.getByRole('group'))
    assert.equal(live(), '')
    fireEvent.keyDown(screen.getByRole('group'), { key: 'Escape' })
    fireEvent.keyDown(screen.getByRole('group'), { key: 'ArrowLeft' })
    assert.equal(live(), 'picked 20')
  })

  test('with no values it draws nothing and asks for no tip', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(240)
    let asked = false
    const { container } = render(<DotChart label="Empty" values={[]} current={0} highlightFrom={0} tip={() => { asked = true; return 'x' }} />)
    assert.equal(container.querySelector('svg')!.childElementCount, 0)
    assert.equal(asked, false)
    assert.ok(!container.innerHTML.includes('NaN'))
  })

  test('the recent stretch is mint, later hours faint, and the picked column white', () => {
    // 240px at a 10px pitch gives 24 columns: one per hour, starting 5px in.
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(240)
    const { container } = render(chart())
    const xs = (cls: string) => [...container.querySelectorAll(`circle.${cls}`)].map((c) => Number(c.getAttribute('cx')))
    const hi = xs(styles.hi)
    assert.ok(hi.length > 0 && hi.every((x) => x >= 185 && x <= 215), 'mint only from hour 18 to hour 21')
    assert.deepEqual([...new Set(xs(styles.future))], [225, 235], 'the two later hours are faint')
    assert.equal(xs(styles.picked).length, 0, 'nothing is white until a column is picked')
    fireEvent.keyDown(screen.getByRole('group'), { key: 'ArrowLeft' })
    assert.deepEqual([...new Set(xs(styles.picked))], [205])
    assert.equal(container.querySelector(`.${styles.marker}`)!.getAttribute('cx'), '205')
  })

  describe('with losses', () => {
    // 240px at a 10px pitch gives 24 columns, one per value. A column draws its level in dots, and at least two.
    const columns = (values: readonly number[]) => {
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(240)
      const { container } = render(<DotChart label="Net revenue by hour" values={values} current={23} highlightFrom={18} tip={(i) => `₹${values[i]}`} />)
      const count = new Map<number, number>()
      for (const c of container.querySelectorAll(`circle.${styles.dot}`)) count.set(Number(c.getAttribute('cx')), (count.get(Number(c.getAttribute('cx'))) ?? 0) + 1)
      return [...count.values()]
    }

    test('an all-negative series draws no full-height column, only the floor', () => {
      assert.deepEqual([...new Set(columns(HOURS.map((v) => -v)))], [2])
    })

    test('in a mixed series a loss draws at the floor and its tip keeps the sign', () => {
      const mixed = HOURS.map((v, i) => (i % 2 ? -v : v))
      const asZero = columns(HOURS.map((v, i) => (i % 2 ? 0 : v)))
      cleanup()
      const counts = columns(mixed)
      assert.deepEqual(counts, asZero, 'a loss draws as a zero does')
      assert.ok(counts.every((n, i) => (i % 2 ? n === 2 : true)) && Math.max(...counts) > 2, counts.join(','))
      fireEvent.keyDown(screen.getByRole('group'), { key: 'ArrowLeft' })
      assert.ok(drawnTip(`₹${mixed[22]}`))
    })
  })
})

