import { afterEach, describe, test } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useDashboardStore } from '@/state/dashboardStore'
import { DashboardHead } from './DashboardHead'

afterEach(cleanup)

describe('DashboardHead', () => {
  test('the period control sets the dashboard store range; no greeting', () => {
    useDashboardStore.getState().setDateRangePreset('today')
    render(<DashboardHead tabs={<span>tabs</span>} />)
    fireEvent.click(screen.getByRole('button', { name: '7 days' }))
    assert.equal(useDashboardStore.getState().filters.dateRange.preset, 'last7days')
    assert.ok(screen.getByText('tabs'))
    assert.ok(!screen.queryByRole('heading'))
  })

  test('the Overview keeps only the tab row: no Today / 7 days / 30 days', () => {
    render(<DashboardHead period={false} tabs={<span>tabs</span>} />)
    assert.ok(!screen.queryByRole('button', { name: '7 days' }))
    assert.ok(screen.getByText('tabs'))
  })

  test('a stored period the control has no button for is shown as text beside it', () => {
    useDashboardStore.getState().setDateRangePreset('lastMonth')
    render(<DashboardHead />)
    assert.match(screen.getByText(/^Last month · /).textContent ?? '', /^Last month · \d{1,2} [A-Z][a-z]{2} – \d{1,2} [A-Z][a-z]{2}$/)
    for (const name of ['Today', '7 days', '30 days']) {
      assert.equal(screen.getByRole('button', { name }).getAttribute('aria-pressed'), 'false')
    }
  })
})
