import { afterEach, test } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, render, screen, within } from '@testing-library/react'
import { IconClock } from '@tabler/icons-react'
import { Stat } from './Stat'
import { StatStrip } from './StatStrip'
import statStyles from './Stat.module.css'

afterEach(cleanup)

test('StatStrip is one region named by its label', () => {
  render(
    <StatStrip label="Today">
      <Stat variant="bare" label="Deposits" value="12" />
      <Stat variant="bare" label="Withdrawals" value="4" />
    </StatStrip>,
  )
  const strip = screen.getByRole('group', { name: 'Today' })
  assert.ok(within(strip).getByText('Deposits'))
  assert.ok(within(strip).getByText('Withdrawals'))
})

test('a stat in the strip is a segment: no icon tile, the strip look', () => {
  const { container } = render(
    <StatStrip label="Today">
      <Stat variant="bare" label="Pending" value="₹4.82L" icon={<IconClock aria-label="Clock" />} note="12 requests" />
    </StatStrip>,
  )
  const stat = container.querySelector(`.${statStyles.stat}`)
  assert.ok(stat?.classList.contains(statStyles.segment))
  assert.equal(container.querySelector('[aria-label="Clock"]') === null, true)
  assert.equal(stat?.textContent, 'Pending₹4.82L12 requests')
})

test('a stat outside a strip keeps its tile', () => {
  const { container } = render(<Stat label="Pending" value="12" icon={<IconClock aria-label="Clock" />} />)
  assert.equal(container.querySelector('[aria-label="Clock"]') !== null, true)
  assert.equal(container.querySelector(`.${statStyles.segment}`) === null, true)
})
