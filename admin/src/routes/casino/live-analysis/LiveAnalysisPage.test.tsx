import assert from 'node:assert/strict'
import { ApolloLink, Observable, type Operation } from '@apollo/client'
import { MockedProvider } from '@apollo/client/testing'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import dayjs from 'dayjs'
import utc from 'dayjs/plugin/utc'
import timezone from 'dayjs/plugin/timezone'
import { beforeEach, describe, test } from 'vitest'
import { CurrencyProvider } from '@/shared/core/CurrencyContext'
import { useAuthStore } from '@/shared/core/authStore'
import { useUIStore } from '@/shared/core/uiStore'
import { casinoFixtureResponse, casinoDashboardFixture } from '../../../../test/casinoLivePreviewData'
import type { CasinoDashboard } from './casinoLiveModel'
import LiveAnalysisPage from './LiveAnalysisPage'

dayjs.extend(utc); dayjs.extend(timezone)
let calls: Array<{ name: string; variables: Record<string, unknown> }>
let activeSubscriptions: Set<string>
let dashboardObservers: Map<number, (snapshot: CasinoDashboard) => void>
beforeEach(() => {
  calls = []; activeSubscriptions = new Set(); dashboardObservers = new Map(); localStorage.clear()
  useAuthStore.setState({ user: undefined, agent: undefined, token: undefined, roles: [], permissions: [{ domain: 'casino.live-analysis', actions: ['view'] }] })
})
function mount(options: { holdDashboard?: boolean; holdWindow?: number; dashboardError?: boolean } = {}) {
  const link = new ApolloLink(operation => new Observable(observer => {
    calls.push({ name: operation.operationName, variables: JSON.parse(JSON.stringify(operation.variables)) as Record<string, unknown> })
    if (operation.operationName === 'CasinoLiveDashboard' || operation.operationName === 'CasinoPlayerEvents') activeSubscriptions.add(operation.operationName)
    if (operation.operationName === 'CasinoLiveDashboard') {
      const window = Number(operation.variables.scope?.windowMins)
      dashboardObservers.set(window, snapshot => observer.next({ data: { casinoLiveDashboard: snapshot } }))
      if (options.dashboardError) { queueMicrotask(() => observer.error(new Error('Dashboard stream unavailable'))); return }
      if (options.holdDashboard || options.holdWindow === window) return () => { activeSubscriptions.delete(operation.operationName) }
    }
    queueMicrotask(() => { observer.next(casinoFixtureResponse(operation as Operation)); if (operation.operationName !== 'CasinoLiveDashboard' && operation.operationName !== 'CasinoPlayerEvents') observer.complete() })
    return () => { activeSubscriptions.delete(operation.operationName) }
  }))
  return render(<MockedProvider link={link} addTypename={false}><CurrencyProvider><MemoryRouter><LiveAnalysisPage /></MemoryRouter></CurrencyProvider></MockedProvider>)
}
async function menuItem(name: string, role: 'menuitem' | 'menuitemcheckbox' = 'menuitem') {
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
  return screen.findByRole(role, { name })
}
describe('complete casino live workspace', () => {
  test('retains RBAC denial without querying live data', () => {
    useAuthStore.setState({ permissions: [] })
    mount()
    assert.ok(screen.getByText('Access denied'))
    assert.equal(calls.length, 0)
  })
  test('uses persisted valid window and exact tenant/whitelabel subscription scope', async () => {
    localStorage.setItem('liveCasinoAnalysis_windowMins', '60')
    mount()
    await screen.findByRole('heading', { name: 'Live Casino Intelligence' })
    await waitFor(() => assert.ok(calls.some(call => call.name === 'CasinoLiveDashboard')))
    assert.deepEqual(calls.find(call => call.name === 'CasinoLiveDashboard')?.variables, { scope: { tenant: 'default', whitelabelId: 'default', windowMins: 60 } })
    fireEvent.change(screen.getByRole('combobox', { name: 'Time window' }), { target: { value: '30' } })
    await waitFor(() => assert.ok(calls.some(call => call.name === 'CasinoLiveDashboard' && (call.variables.scope as { windowMins: number }).windowMins === 30)))
    assert.equal(localStorage.getItem('liveCasinoAnalysis_windowMins'), '30')
  })
  test('shows each original view rather than header-only migration', async () => {
    // The platform administrator: the only caller the server lets place test bets.
    useAuthStore.setState({ permissions: [{ domain: 'all', actions: ['*'] }] })
    mount()
    await screen.findByRole('region', { name: 'Exposure & Payouts' })
    for (const [tab, heading] of [['Analytics', 'Player Journey Mapping'], ['Performance', 'Risk Analytics'], ['Heatmap', 'Games Activity Heatmap'], ['Bet List', 'Bet List'], ['Compare', 'Comparison Controls'], ['Players', 'Player Overview'], ['Testing', 'Test Bets Panel']]) {
      fireEvent.click(screen.getByRole('tab', { name: tab }))
      assert.ok(await screen.findByRole('region', { name: heading }))
      assert.equal(screen.getByRole('tab', { name: tab }).getAttribute('aria-selected'), 'true')
    }
  })
  test('pauses only the documented subscription streams and Refresh resumes without new APIs', async () => {
    mount()
    await screen.findByRole('region', { name: 'Exposure & Payouts' })
    await waitFor(() => assert.equal(activeSubscriptions.size, 2))
    fireEvent.click(await menuItem('Auto-refresh', 'menuitemcheckbox'))
    await waitFor(() => assert.equal(activeSubscriptions.size, 0))
    assert.ok(screen.getByText(/Individual tab queries keep their own polling/))
    fireEvent.click(await menuItem('Refresh now'))
    await waitFor(() => assert.equal(activeSubscriptions.size, 2))
    assert.equal((await menuItem('Auto-refresh', 'menuitemcheckbox')).getAttribute('aria-checked'), 'true')
    assert.equal(calls.filter(call => call.name === 'CasinoLiveDashboard').length, 2)
    // the menu is still open from reading Auto-refresh
    fireEvent.click(screen.getByRole('menuitem', { name: 'Refresh now' }))
    await waitFor(() => assert.equal(calls.filter(call => call.name === 'CasinoLiveDashboard').length, 3))
  })
  test('preserves complete server pagination, filters, exact server status and clear/reset', async () => {
    mount(); fireEvent.click(await screen.findByRole('tab', { name: 'Bet List' }))
    // One card: the filters in its head, the count on its second line, the range in the pager (no "Showing").
    const region = await screen.findByRole('region', { name: 'Bet List' })
    await within(region).findByText('1–20 of 24')
    assert.ok(within(region).getByText('24 bets'))
    assert.ok(within(region).getByRole('table', { name: 'Live casino bets' }))
    assert.equal(screen.queryAllByText(/^Showing/).length, 0)
    assert.equal(Boolean(screen.queryByText('All casino bets & transactions')), false)
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    await screen.findByText('21–24 of 24')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search casino bets' }), { target: { value: 'Asha' } })
    await screen.findByText('1–8 of 8')
    fireEvent.change(screen.getByRole('combobox', { name: 'Status' }), { target: { value: 'won' } })
    await waitFor(() => assert.ok(calls.some(call => call.name === 'CasinoLiveBetsPage' && JSON.stringify((call.variables.filters as { status?: string[] }).status) === '["won"]')))
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
    await screen.findByText('1–20 of 24')
  })
  test('a Super Admin with no whitelabel selected is asked to pick one on the Bet List, which queries and polls nothing', async () => {
    // Core mode read the platform's own tenant, which holds no bets: the tab showed "0 bets" every 5 seconds.
    const ui = useUIStore.getState()
    useAuthStore.setState({ roles: ['Super Admin'] }); useUIStore.setState({ directorMode: 'core', selectedWhitelabelId: null })
    try {
      const core = mount(); fireEvent.click(await screen.findByRole('tab', { name: 'Bet List' }))
      const region = await screen.findByRole('region', { name: 'Bet List' })
      assert.ok(within(region).getByText('Select a whitelabel'))
      assert.equal(within(region).queryByRole('searchbox', { name: 'Search casino bets' }), null)
      assert.equal(screen.queryByRole('table', { name: 'Live casino bets' }), null)
      assert.equal(calls.some(call => call.name === 'CasinoLiveBetsPage'), false)
      core.unmount()
      // With a site selected the same admin gets the list.
      useUIStore.setState({ directorMode: 'whitelabel', selectedWhitelabelId: 'grandwinn-com' })
      mount(); fireEvent.click(await screen.findByRole('tab', { name: 'Bet List' }))
      await screen.findByText('1–20 of 24')
      assert.ok(calls.some(call => call.name === 'CasinoLiveBetsPage'))
    } finally {
      useAuthStore.setState({ roles: [] }); useUIStore.setState({ directorMode: ui.directorMode, selectedWhitelabelId: ui.selectedWhitelabelId })
    }
  })
  test('retains player rankings and original ten table fields after selected sort', async () => {
    mount(); fireEvent.click(await screen.findByRole('tab', { name: 'Players' }))
    const top = await screen.findByRole('region', { name: 'Top Players' })
    const table = await within(top).findByRole('table', { name: 'Top players' })
    await waitFor(() => assert.equal(within(table).getAllByRole('row').length, 4))
    assert.equal(within(table).getAllByRole('columnheader').length, 10)
    // The sort is one segmented switch, not four buttons with an ink one among them.
    const sortBy = within(top).getByRole('group', { name: 'Sort top players by' })
    fireEvent.click(within(sortBy).getByRole('button', { name: 'GGR' }))
    assert.equal(within(sortBy).getByRole('button', { name: 'GGR' }).getAttribute('aria-pressed'), 'true')
    assert.ok(within(table).getAllByRole('row')[1].textContent?.includes('Mina'))
  })
  test('the Testing tab is offered only to the platform administrator, whom the server lets place test bets', async () => {
    // A Whitelabel Admin or an agent saw the whole form and was refused on every submit.
    mount()
    await screen.findByRole('region', { name: 'Exposure & Payouts' })
    assert.ok(screen.getByRole('tab', { name: 'Players' }))
    assert.equal(screen.queryByRole('tab', { name: 'Testing' }), null)
    assert.equal(screen.queryByRole('region', { name: 'Test Bets Panel' }), null)
  })
  test('Players, Bet List and Testing open before the dashboard snapshot arrives', async () => {
    useAuthStore.setState({ permissions: [{ domain: 'all', actions: ['*'] }] })
    mount({ holdDashboard: true })
    await screen.findByText('Loading live intelligence data...')
    for (const [tab, heading] of [['Players', 'Player Overview'], ['Bet List', 'Bet List'], ['Testing', 'Test Bets Panel']]) {
      fireEvent.click(screen.getByRole('tab', { name: tab }))
      assert.ok(await screen.findByRole('region', { name: heading }))
      assert.equal(screen.queryByText('Loading live intelligence data...'), null)
    }
    assert.equal(calls.some(call => ['CreateTestCasinoBet', 'SettleTestCasinoBet'].includes(call.name)), false)
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }))
    assert.ok(screen.getByText('Loading live intelligence data...'))
  })
  test('dashboard errors leave independently queried lists available with a retry action', async () => {
    mount({ dashboardError: true })
    await screen.findByText('Dashboard stream unavailable')
    fireEvent.click(screen.getByRole('tab', { name: 'Bet List' }))
    assert.ok(await screen.findByRole('table', { name: 'Live casino bets' }))
    assert.ok(screen.getByRole('button', { name: 'Retry' }))
  })
  test('changing the time window clears old statistics while a delayed new-scope snapshot loads', async () => {
    mount({ holdWindow: 30 })
    await screen.findByRole('region', { name: 'Exposure & Payouts' })
    fireEvent.change(screen.getByRole('combobox', { name: 'Time window' }), { target: { value: '30' } })
    await waitFor(() => assert.ok(dashboardObservers.has(30)))
    const pendingStatistics = screen.getByRole('region', { name: 'casino live statistics' })
    assert.ok(pendingStatistics.querySelector('[aria-busy="true"]'))
    assert.ok(!within(pendingStatistics).queryByText(/10,000/))
    assert.ok(screen.getByText('Loading live intelligence data...'))
    await act(async () => { dashboardObservers.get(10)?.(casinoDashboardFixture) })
    assert.ok(pendingStatistics.querySelector('[aria-busy="true"]'))
    await act(async () => { dashboardObservers.get(30)?.({ ...casinoDashboardFixture, kpis: { ...casinoDashboardFixture.kpis, wagered: 22222 } }) })
    const statistics = screen.getByRole('region', { name: 'casino live statistics' })
    assert.ok(within(statistics).getByText(/22,222/))
  })
})
