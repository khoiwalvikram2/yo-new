import { test, describe, vi } from 'vitest'
import assert from 'node:assert/strict'
import { fireEvent, render, screen } from '@testing-library/react'
import { LineChart, type LineSeries } from './LineChart'
import styles from './LineChart.module.css'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const SERIES: readonly [LineSeries, LineSeries] = [
  { name: 'Deposits', values: [82, 88, 79, 95, 101, 97, 108, 104, 112, 109, 118, 124] },
  { name: 'Withdrawals', values: [61, 66, 60, 71, 74, 70, 79, 77, 83, 80, 86, 92] },
]
const chart = () => (
  <LineChart
    label="Deposits and withdrawals by month"
    categories={MONTHS}
    series={SERIES}
    yTicks={[{ value: 60, label: '60L' }, { value: 100, label: '1Cr' }]}
    initial={10}
    format={(v) => `₹${v}L`}
    title={(i) => `${MONTHS[i]} 2026`}
  />
)

describe('LineChart', () => {
  test('opens on the initial category with both values in the tooltip', () => {
    render(chart())
    assert.ok(screen.getByText('Nov 2026'))
    assert.ok(screen.getByText('₹118L'))
    assert.ok(screen.getByText('₹86L'))
  })

  test('arrow keys move the picked category', () => {
    render(chart())
    const group = screen.getByRole('group', { name: 'Deposits and withdrawals by month' })
    assert.equal(group.getAttribute('tabindex'), '0')
    fireEvent.keyDown(group, { key: 'ArrowLeft' })
    assert.ok(screen.getByText('Oct 2026'))
    assert.ok(screen.getByText('₹109L'))
    assert.ok(screen.getByText('₹80L'))
  })

  test('draws a dashed line, a striped area and a solid line, and bolds the picked category', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600)
    const { container } = render(chart())
    for (const cls of [styles.first, styles.second]) assert.ok(container.querySelector(`path.${cls}`), cls)
    assert.ok(container.querySelector('path[mask]'), 'the striped area')
    const picked = [...container.querySelectorAll(`text.${styles.on}`)].map((t) => t.textContent)
    assert.deepEqual(picked, ['Nov'])
    assert.equal(container.querySelectorAll('line').length, 1, 'one guide and no grid lines')
  })

  test('an initial category past the end opens on the last one', () => {
    render(<LineChart label="Year" categories={MONTHS} series={SERIES} yTicks={[]} initial={20} format={(v) => `₹${v}L`} title={(i) => `${MONTHS[i]} 2026`} />)
    assert.ok(screen.getByText('Dec 2026'))
    assert.ok(screen.getByText('₹124L'))
  })

  test('with no categories it draws nothing and asks for no title', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600)
    let asked = false
    const empty: readonly [LineSeries, LineSeries] = [{ name: 'A', values: [] }, { name: 'B', values: [] }]
    const { container } = render(<LineChart label="Empty" categories={[]} series={empty} yTicks={[]} initial={0} format={String} title={() => { asked = true; return 'x' }} />)
    assert.equal(container.querySelector('svg')!.childElementCount, 0)
    assert.equal(asked, false)
    assert.ok(!container.innerHTML.includes('NaN'))
  })

  test('only a keyboard pick is read out', () => {
    const { container } = render(chart())
    const live = () => container.querySelector('[aria-live="polite"]')!.textContent
    fireEvent.pointerMove(screen.getByRole('group'))
    assert.equal(live(), '')
    fireEvent.keyDown(screen.getByRole('group'), { key: 'Escape' })
    fireEvent.keyDown(screen.getByRole('group'), { key: 'ArrowLeft' })
    assert.equal(live(), 'Oct 2026: Deposits ₹109L, Withdrawals ₹80L')
  })

  test('a denser line still passes through each category value', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600)
    const dense: readonly [LineSeries, LineSeries] = [
      { name: 'Deposits', values: [82, 86], points: [82, 90, 86] },
      { name: 'Withdrawals', values: [61, 66] },
    ]
    const { container } = render(
      <LineChart label="Two months" categories={['Jan', 'Feb']} series={dense} yTicks={[]} initial={1} format={String} title={String} />,
    )
    const d = container.querySelector(`path.${styles.first}`)!.getAttribute('d')!
    const [x, y] = d.split(' ').at(-1)!.split(',').map(Number)
    const marker = container.querySelector(`circle.${styles.mark1}`)!
    assert.ok(Math.abs(x - Number(marker.getAttribute('cx'))) < 0.1 && Math.abs(y - Number(marker.getAttribute('cy'))) < 0.1, 'the line ends on the marker')
  })

  test('a series shorter than the categories draws and says nothing for the missing months', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600)
    const short: readonly [LineSeries, LineSeries] = [
      { name: 'Deposits', values: SERIES[0].values.slice(0, 10) },
      { name: 'Withdrawals', values: SERIES[1].values },
    ]
    const asked: unknown[] = []
    const format = (v: number) => {
      asked.push(v)
      return `₹${v.toFixed(0)}L`
    }
    const { container } = render(<LineChart label="Year" categories={MONTHS} series={short} yTicks={[]} initial={11} format={format} title={(i) => `${MONTHS[i]} 2026`} />)
    assert.ok(!container.innerHTML.includes('NaN'))
    assert.ok(asked.every((v) => typeof v === 'number'))
    assert.ok(screen.getByText('₹92L'), 'the series that has the month still shows it')
  })

  test('the tooltip stays above the date row when the picked point lies on the base line', () => {
    const flat: readonly [LineSeries, LineSeries] = [
      { name: 'Deposits', values: MONTHS.map(() => 0) },
      { name: 'Withdrawals', values: MONTHS.map(() => 0) },
    ]
    render(<LineChart label="Flat" categories={MONTHS} series={flat} yTicks={[]} initial={11} format={(v) => `₹${v}`} title={(i) => MONTHS[i]} />)
    const tip = screen.getByText('Dec').closest('[aria-hidden="true"]') as HTMLElement
    // the tip is centred on its y; centred at most 42px above the base line (162), its bottom stays over the dates
    assert.ok(parseFloat(tip.style.top) <= 162 - 42, `top ${tip.style.top}`)
  })
})

describe('LineChart, comparing a running period', () => {
  const hours = Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, '0')}:00`)
  const yesterday = hours.map((_, i) => 100 + i * 10)
  const today = [20, 60, 90, 130, 170]
  const compare = (extra: Partial<Parameters<typeof LineChart>[0]> = {}) => (
    <LineChart
      label="Today against yesterday"
      categories={hours}
      series={[{ name: 'Yesterday', values: yesterday }, { name: 'Today', values: today }]}
      yTicks={[]}
      initial={4}
      format={(v) => `₹${v}`}
      title={(i) => hours[i]}
      tone="compare"
      nowIndex={4}
      {...extra}
    />
  )

  test('the area under a 5-point current line on a 24-hour axis closes at its fifth point, not the right edge', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600)
    const { container } = render(compare())
    const area = container.querySelector('path[mask]')!.getAttribute('d')!
    const [, end] = /L([\d.]+),162L[\d.]+,162Z$/.exec(area)!
    const now = container.querySelector(`circle.${styles.now}`)!
    assert.ok(Math.abs(Number(end) - Number(now.getAttribute('cx'))) < 0.1, `area ends at ${end}, the now dot at ${now.getAttribute('cx')}`)
    assert.ok(Number(end) < 300, 'well short of the right edge')
  })

  test('the tooltip waits for the pointer or the arrow keys, then reads the current figure first', () => {
    const { container } = render(compare())
    assert.ok(!screen.queryByText('Today', { selector: 'span' }), 'no pinned tip over the comparison line')
    const plot = container.querySelector('[tabindex="0"]') as HTMLElement
    fireEvent.keyDown(plot, { key: 'ArrowLeft' })
    fireEvent.keyDown(plot, { key: 'ArrowRight' })
    const tip = screen.getByText('Today', { selector: 'span' }).closest('[aria-hidden="true"]')!
    assert.match(tip.textContent ?? '', /04:00.*Today\s*₹170.*Yesterday\s*₹140/)
  })

  test('a quiet period draws only the comparison, with its note', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600)
    const { container } = render(compare({ series: [{ name: 'Yesterday', values: yesterday }, { name: 'Today', values: [0, 0] }], flatNote: 'Nothing settled yet today' }))
    assert.ok(screen.getByText('Nothing settled yet today'))
    assert.ok(container.querySelector(`path.${styles.first}`))
    assert.ok(!container.querySelector(`path.${styles.second}`))
    assert.ok(!container.querySelector('path[mask]'))
    assert.ok(!container.querySelector(`circle.${styles.now}`))
  })
})
