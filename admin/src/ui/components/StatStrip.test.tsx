import { afterEach, test } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, render, screen, within } from '@testing-library/react'
import { Stat } from './Stat'
import { StatStrip } from './StatStrip'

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
