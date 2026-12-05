/**
 * The results table on the page grammar: the card carries no title (the toolbar counts the results), the card's
 * head comes from the page, the headers read in sentence case, a row shows one icon (Rollback) and its "…" menu
 * holds Copy result ID, and the empty state is one line.
 */
import assert from 'node:assert/strict'
import { afterEach, describe, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { SportsResult } from '../../../../modules/sports/results'
import { ResultsTable } from './ResultsTable'

const hooks = vi.hoisted(() => ({ rollback: vi.fn(), copy: vi.fn() }))
vi.mock('../../../../modules/sports/results', () => ({ useRollbackSportsResult: () => [hooks.rollback, { loading: false }] }))
vi.mock('@/shared/utils/clipboard', () => ({ copyToClipboard: hooks.copy }))
vi.mock('@/shared/core/useFormatDate', async () => {
  const { formatInTimeZone } = await import('@/shared/utils/date')
  return {
    useFormatDate: () => ({
      formatDate: (value: string, pattern = 'dd MMM yyyy') => formatInTimeZone(value, pattern, 'Asia/Kolkata'),
      formatTime: (value: string, pattern = 'HH:mm') => formatInTimeZone(value, pattern, 'Asia/Kolkata'),
      formatDateTime: (value: string, pattern = 'dd MMM yyyy HH:mm') => formatInTimeZone(value, pattern, 'Asia/Kolkata'),
    }),
  }
})
afterEach(cleanup)

const result = (patch: Partial<SportsResult> = {}): SportsResult => ({
  id: 'result-1',
  whitelabelId: 'wl-1',
  sportId: 'sport-1',
  leagueId: 'league-1',
  eventId: 'event-1',
  marketId: 'market-1',
  marketType: 'exchange',
  selectionName: 'India',
  declaredBy: 'admin-1',
  declaredByName: 'Asha',
  declaredAt: '2026-01-01T06:30:00.000Z',
  createdAt: '2026-01-01T06:30:00.000Z',
  sport: { id: 'sport-1', name: 'Cricket', sportCode: 'cricket' },
  league: { id: 'league-1', name: 'IPL' },
  event: { id: 'event-1', name: 'India v Australia' },
  market: { id: 'market-1', name: 'Match Odds', type: 'exchange' },
  ...patch,
})

describe('ResultsTable', () => {
  test('no card title or Refresh in the card; the page head sits on top; sentence-case headers', () => {
    render(<ResultsTable results={[result()]} fetching={false} onRefetch={() => {}} head={<p>card head</p>} />)
    assert.ok(screen.getByText('card head'))
    assert.equal(screen.queryByRole('heading', { name: 'Results' }) === null, true)
    assert.equal(screen.queryByRole('button', { name: 'Refresh' }) === null, true)
    const table = screen.getByRole('table', { name: 'Sports results' })
    assert.deepEqual(within(table).getAllByRole('columnheader').map((header) => header.textContent), [
      'Sport / league / event', 'Market', 'Type', 'Result', 'Status', 'Declared by', 'Declared at', 'Rollback info', 'Actions',
    ])
    const [, row] = within(table).getAllByRole('row')
    assert.ok(within(row).getByText('Exchange'), 'the market type in sentence case')
  })

  test('a live result shows one icon, Rollback, and its menu copies the result ID', async () => {
    render(<ResultsTable results={[result()]} fetching={false} onRefetch={() => {}} />)
    const [, row] = within(screen.getByRole('table', { name: 'Sports results' })).getAllByRole('row')
    const actions = within(row).getAllByRole('cell').at(-1) as HTMLElement
    assert.deepEqual(within(actions).getAllByRole('button').map((button) => button.getAttribute('aria-label')), [
      'Rollback result for India v Australia, Match Odds', 'More actions for result-1',
    ])
    assert.equal(within(row).queryByRole('button', { name: 'Copy result ID' }) === null, true, 'no copy icon in the cell')
    fireEvent.click(within(actions).getByRole('button', { name: 'More actions for result-1' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy result ID' }))
    await waitFor(() => assert.deepEqual(hooks.copy.mock.calls.at(-1), ['result-1', 'Result ID copied to clipboard']))
  })

  test('a rolled-back result has no Rollback; the menu still copies its ID', () => {
    render(<ResultsTable results={[result({ rolledBackAt: '2026-01-01T08:00:00.000Z' })]} fetching={false} onRefetch={() => {}} />)
    const [, row] = within(screen.getByRole('table', { name: 'Sports results' })).getAllByRole('row')
    const actions = within(row).getAllByRole('cell').at(-1) as HTMLElement
    assert.deepEqual(within(actions).getAllByRole('button').map((button) => button.getAttribute('aria-label')), ['More actions for result-1'])
    assert.ok(within(row).getByText('Rolled back'))
  })

  test('the empty state is one line with no button', () => {
    render(<ResultsTable results={[]} fetching={false} onRefetch={() => {}} />)
    assert.ok(screen.getByText('No results found'))
    assert.equal(screen.queryByText('Adjust your filters to see results') === null, true)
    assert.equal(screen.queryByRole('button', { name: 'Adjust Filters' }) === null, true)
  })
})
