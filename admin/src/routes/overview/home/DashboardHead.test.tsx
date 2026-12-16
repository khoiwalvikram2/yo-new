import { afterEach, describe, test } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useDashboardStore } from '@/state/dashboardStore'
import { DashboardHead } from './DashboardHead'

afterEach(cleanup)

describe('DashboardHead', () => {
  test('the period control sets the dashboard store range', () => {
    useDashboardStore.getState().setDateRangePreset('today')
    render(<DashboardHead name="aarav mehta" />)
    fireEvent.click(screen.getByRole('button', { name: '7 days' }))
    assert.equal(useDashboardStore.getState().filters.dateRange.preset, 'last7days')
    assert.match(screen.getByRole('heading', { level: 2 }).textContent ?? '', /^Good (morning|afternoon|evening), Aarav$/)
  })

  test('without the period control (other tabs keep the period button) the head shows no Today / 7 days / 30 days', () => {
    render(<DashboardHead name="aarav mehta" period={false} />)
    assert.ok(!screen.queryByRole('button', { name: '7 days' }))
  })

  test('the Overview keeps only the tab row: no greeting, no date line', () => {
    render(<DashboardHead name="aarav mehta" period={false} greeting={false} tabs={<span>tabs</span>} />)
    assert.ok(!screen.queryByRole('heading', { level: 2 }))
    assert.ok(!screen.queryByText(/IST/))
    assert.ok(screen.getByText('tabs'))
  })

  test('a stored period the control has no button for is shown as text beside it', () => {
    useDashboardStore.getState().setDateRangePreset('lastMonth')
    render(<DashboardHead name="aarav" />)
    assert.match(screen.getByText(/^Last month · /).textContent ?? '', /^Last month · \d{1,2} [A-Z][a-z]{2} – \d{1,2} [A-Z][a-z]{2}$/)
    for (const name of ['Today', '7 days', '30 days']) {
      assert.equal(screen.getByRole('button', { name }).getAttribute('aria-pressed'), 'false')
    }
  })

  test('the date line carries the scope, for phones where the toolbar hides its second line', () => {
    render(<DashboardHead name="aarav" scope="All whitelabels" />)
    assert.match(screen.getByText(/IST/).textContent ?? '', /IST · All whitelabels$/)
  })
})
