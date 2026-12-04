import { test, describe, vi } from 'vitest'
import assert from 'node:assert/strict'
import { fireEvent, render, screen } from '@testing-library/react'
import { DotChart } from './DotChart'
import styles from './DotChart.module.css'

const HOURS = [3.1, 2.2, 1.4, 1, 0.8, 0.9, 1.6, 2.4, 3.2, 3.9, 4.4, 4.1, 4.6, 5.2, 5.6, 5.1, 5.9, 6.8, 8.2, 8.9, 9.4, 8.6, 6.1, 4.2]
const tip = (i: number, hovered: boolean) => `${hovered ? 'picked' : 'now'} ${i}`
const chart = () => <DotChart label="Net revenue by hour" values={HOURS} current={21} highlightFrom={18} futureFaint tip={tip} />

describe('DotChart', () => {
  test('is a group named by its label that the keyboard can read', () => {
    render(chart())
    const group = screen.getByRole('group', { name: 'Net revenue by hour' })
    assert.equal(group.getAttribute('tabindex'), '0')
  })

  test('the tip shows the current value until a column is picked', () => {
    render(chart())
    assert.ok(screen.getByText('now 21'))
    const group = screen.getByRole('group')
    fireEvent.keyDown(group, { key: 'ArrowLeft' })
    assert.ok(screen.getByText('picked 20'))
    for (let i = 0; i < 3; i++) fireEvent.keyDown(group, { key: 'ArrowRight' })
    assert.ok(screen.getByText('picked 21'), 'a later hour cannot be picked')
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
})
