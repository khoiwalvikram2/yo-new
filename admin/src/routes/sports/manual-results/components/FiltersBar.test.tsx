/**
 * The results card's head: the status as segmented tabs (All, Active, Rolled back), then the one search, the date
 * range in sight and the other filters behind Filters, whose count leaves the tab out.
 */
import assert from 'node:assert/strict'
import { afterEach, describe, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { SportsResultFilters } from '../../../../modules/sports/results'
import { defaultManualResultFilters } from '../manualResultsModel'
import { FiltersBar } from './FiltersBar'

const hooks = vi.hoisted(() => ({ useQuery: vi.fn(() => ({ data: undefined })) }))
vi.mock('@apollo/client', async (original) => ({ ...await original<typeof import('@apollo/client')>(), useQuery: hooks.useQuery }))
afterEach(cleanup)

function renderBar(filters: SportsResultFilters = defaultManualResultFilters()) {
  const onChangeFilters = vi.fn()
  const onClearAll = vi.fn()
  render(<FiltersBar filters={filters} onChangeFilters={onChangeFilters} onClearAll={onClearAll} />)
  return { onChangeFilters, onClearAll }
}

describe('manual results filters', () => {
  test('the status is a row of segmented tabs; a tab sends the legacy rolledBack value from page 1', () => {
    const { onChangeFilters } = renderBar({ ...defaultManualResultFilters(), page: 3 })
    const tabs = screen.getByRole('tablist', { name: 'Status' })
    assert.deepEqual([...tabs.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent), ['All', 'Active', 'Rolled back'])
    assert.equal(screen.getByRole('tab', { name: 'All' }).getAttribute('aria-selected'), 'true')
    fireEvent.click(screen.getByRole('tab', { name: 'Rolled back' }))
    assert.equal(onChangeFilters.mock.calls.at(-1)?.[0].rolledBack, true)
    assert.equal(onChangeFilters.mock.calls.at(-1)?.[0].page, 1)
    fireEvent.click(screen.getByRole('tab', { name: 'Active' }))
    assert.equal(onChangeFilters.mock.calls.at(-1)?.[0].rolledBack, false)
  })

  test('the selected tab follows the filters, and no Status select is left behind Filters', () => {
    renderBar({ ...defaultManualResultFilters(), rolledBack: false })
    assert.equal(screen.getByRole('tab', { name: 'Active' }).getAttribute('aria-selected'), 'true')
    assert.equal(screen.queryByRole('combobox', { name: 'Status' }) === null, true)
    assert.ok(screen.getByRole('searchbox', { name: 'Search results' }))
  })

  test('Clear all shows only for a filter behind the bar, not for the tab', () => {
    renderBar({ ...defaultManualResultFilters(), rolledBack: true })
    assert.equal(screen.queryByRole('button', { name: 'Clear all' }) === null, true)
    cleanup()
    const { onClearAll } = renderBar({ ...defaultManualResultFilters(), rolledBack: true, search: 'goal' })
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
    assert.equal(onClearAll.mock.calls.length, 1)
  })
})
