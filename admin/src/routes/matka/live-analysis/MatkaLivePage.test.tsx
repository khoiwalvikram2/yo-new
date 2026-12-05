import assert from 'node:assert/strict'
import { cloneElement } from 'react'
import { beforeEach, test, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ApolloLink, InMemoryCache, Observable } from '@apollo/client'
import { MockedProvider } from '@apollo/client/testing'
import { MemoryRouter } from 'react-router-dom'
import { useAuthStore } from '@/shared/core/authStore'
import { useUIStore } from '@/shared/core/uiStore'
import { useMatkaLiveStore } from '@/state/matkaLiveStore'
import badge from '@/ui/components/Badge.module.css'
import LiveAnalysisPage from './LiveAnalysisPage'
import { TestBetsPanel } from './tabs/testing/TestBetsPanel'
import { BetList } from './tabs/bet-list/BetList'
import { RiskAnalyticsDashboard } from './tabs/performance/RiskAnalyticsDashboard'
import { TopPlayersTable } from './tabs/players/TopPlayersTable'
import { matkaDashboardFixture, matkaFixtureResponse, type MatkaFixtureState } from '../../../../test/matkaLivePreviewData'
const scope = vi.hoisted(() => ({ tenant: 'tenant-a' }))
vi.mock('@/shared/core/useWhitelabels', () => ({ useCurrentWhitelabel: () => ({ whitelabel: { id: scope.tenant } }) }))
vi.mock('@/shared/core/CurrencyContext', () => ({ useCurrency: () => ({ convertFromWhitelabelCurrency: (amount: number) => amount * 2, formatAmount: (amount: number) => `INR ${Number(amount).toFixed(2)}` }) }))
let calls: Array<{ name: string; variables: Record<string, unknown> }>
let stops: string[]
let exported: Blob | undefined
beforeEach(() => {
  scope.tenant = 'tenant-a'; calls = []; stops = []; exported = undefined
  useMatkaLiveStore.setState({ watchlist: [], savedViews: [] })
  useAuthStore.setState({ token: undefined, agent: undefined, roles: [], permissions: [{ domain: 'matka.live-analysis', actions: ['view'] }, { domain: 'settlements.center', actions: ['view'] }] })
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn((blob: Blob) => { exported = blob; return 'blob:matka-preview' }) })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() }); vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
})
function workspace(children = <LiveAnalysisPage />, state: MatkaFixtureState & { holdDashboard?: boolean; holdTenant?: string } = {}) {
  const localCalls = calls, localStops = stops
  const dashboards: Array<{ tenant: string; send: () => void }> = []
  const link = new ApolloLink(operation => new Observable(observer => {
    localCalls.push({ name: operation.operationName, variables: structuredClone(operation.variables) })
    const send = () => {
      try {
        if (operation.operationName === 'MatkaBets') {
          const query = operation.variables.query || {}
          if (query.status != null) assert.ok(['pending', 'active', 'won', 'lost', 'cancelled', 'void'].includes(query.status))
          if (query.statuses != null) assert.ok(query.statuses.every((value: string) => ['pending', 'active', 'won', 'lost', 'cancelled', 'void'].includes(value)))
        }
        observer.next(matkaFixtureResponse(operation, state))
        const definition = operation.query.definitions.find(node => node.kind === 'OperationDefinition')
        if (definition?.kind === 'OperationDefinition' && definition.operation !== 'subscription') observer.complete()
      } catch (error) { observer.error(error) }
    }
    queueMicrotask(() => {
      if (operation.operationName === 'MatkaLiveDashboard') {
        const tenant = operation.variables.scope.tenant
        dashboards.push({ tenant, send })
        if (state.holdDashboard || state.holdTenant === tenant) return
      }
      send()
    })
    return () => { localStops.push(operation.operationName) }
  }))
  const tree = () => <MockedProvider cache={new InMemoryCache()} link={link}><MemoryRouter>{cloneElement(children)}</MemoryRouter></MockedProvider>
  const view = render(tree())
  return { ...view, updateScope: () => view.rerender(tree()), release: (tenant: string) => dashboards.filter(value => value.tenant === tenant).forEach(value => value.send()) }
}

async function menuItem(name: string, role: 'menuitem' | 'menuitemcheckbox' = 'menuitem') {
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
  return screen.findByRole(role, { name })
}
test('Players and Bet List load while the dashboard is delayed, with valid open-bet statuses', async () => {
  workspace(<LiveAnalysisPage />, { holdDashboard: true })
  await screen.findByText('Loading live Matka intelligence...')
  fireEvent.click(screen.getByRole('tab', { name: 'Players' }))
  await screen.findByRole('heading', { name: 'Player Overview' })
  const table = await screen.findByRole('table', { name: 'Top Matka players' })
  await within(table).findByText('Dev Patel')
  assert.ok(calls.filter(call => call.name === 'MatkaBets').every(call => {
    const query = call.variables.query as { statuses: string[] }
    assert.deepEqual(query.statuses, ['pending', 'active']); return true
  }))
  fireEvent.click(screen.getByRole('tab', { name: 'Bet List' }))
  await screen.findByRole('table', { name: 'Live Matka bets' })
  assert.equal(Boolean(screen.queryByText('Loading live Matka intelligence...')), false)
  assert.equal(calls.some(call => call.name === 'CreateTestMatkaBet'), false)
})

test('the bet list names each payout multiplier with a grey label badge', async () => {
  workspace()
  fireEvent.click(await screen.findByRole('tab', { name: 'Bet List' }))
  const table = await screen.findByRole('table', { name: 'Live Matka bets' })
  const multipliers = await within(table).findAllByText('9x')
  assert.ok(multipliers.every(el => el.classList.contains(badge.label)))
})

test('dashboard failure does not block lists and Retry reconnects statistics', async () => {
  const state = { fail: 'MatkaLiveDashboard' }
  workspace(<LiveAnalysisPage />, state); await screen.findByText('Live Matka data unavailable')
  fireEvent.click(screen.getByRole('tab', { name: 'Bet List' }))
  await screen.findByRole('table', { name: 'Live Matka bets' })
  screen.getByText('Live Matka data unavailable')
  state.fail = ''; fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  fireEvent.click(screen.getByRole('tab', { name: 'Overview' }))
  await screen.findByRole('heading', { name: 'Top Matkas' })
})

test('a delayed tenant change clears previous statistics before its new snapshot arrives', async () => {
  const state = { holdTenant: 'tenant-b' }
  const view = workspace(<LiveAnalysisPage />, state)
  await screen.findByRole('heading', { name: 'Top Matkas' })
  scope.tenant = 'tenant-b'; await act(async () => view.updateScope())
  await screen.findByText('Loading live Matka intelligence...')
  assert.equal(Boolean(screen.queryByRole('heading', { name: 'Top Matkas' })), false)
  const stats = screen.getByRole('region', { name: 'matka live statistics' })
  assert.ok(stats.querySelector('[aria-busy="true"]'))
  assert.equal(Boolean(within(stats).queryByText('INR 20000.00')), false)
  await act(async () => view.release('tenant-a'))
  assert.equal(Boolean(screen.queryByRole('heading', { name: 'Top Matkas' })), false)
  await act(async () => view.release('tenant-b'))
  await screen.findByRole('heading', { name: 'Top Matkas' })
})
test('main page retains all eight views and original subscription/query scopes without implicit writes', async () => {
  workspace(); await screen.findByRole('heading', { name: 'Top Matkas' })
  assert.equal(screen.getAllByRole('tab').length, 8)
  assert.deepEqual(calls.find(call => call.name === 'MatkaLiveDashboard')?.variables, { scope: { tenant: 'tenant-a', whitelabelId: 'tenant-a' } })
  for (const [label, heading] of [['Analytics', 'Player Journey Mapping'], ['Performance', 'Risk Analytics'], ['Heatmap', 'Player Activity Heatmap'], ['Bet List', 'Live Bet List'], ['Compare', 'Comparison View'], ['Players', 'Player Overview']]) {
    fireEvent.click(screen.getByRole('tab', { name: label })); await screen.findByRole('heading', { name: heading })
  }
  fireEvent.click(screen.getByRole('tab', { name: 'Testing' })); await screen.findByRole('form', { name: 'Test Matka bets' })
  assert.equal(calls.some(call => call.name === 'CreateTestMatkaBet'), false)
})
test('pause keeps the snapshot, ends only dashboard/activity streams and Refresh resumes or restarts exact scopes', async () => {
  workspace(); await screen.findByRole('heading', { name: 'Top Matkas' })
  fireEvent.click(await menuItem('Auto-refresh', 'menuitemcheckbox'))
  await screen.findByText('Dashboard and activity streams paused'); screen.getByRole('heading', { name: 'Top Matkas' })
  await waitFor(() => { assert.ok(stops.includes('MatkaLiveDashboard')); assert.ok(stops.includes('MatkaPlayerEvents')) })
  assert.equal(stops.includes('MatkaExposureBook'), false)
  const before = calls.filter(call => call.name === 'MatkaLiveDashboard').length
  const refresh = await menuItem('Refresh now'); await act(async () => { fireEvent.click(refresh) })
  await waitFor(() => assert.equal(calls.filter(call => call.name === 'MatkaLiveDashboard').length, before + 1))
  const refreshAgain = await menuItem('Refresh now'); await act(async () => { fireEvent.click(refreshAgain) })
  await waitFor(() => assert.equal(calls.filter(call => call.name === 'MatkaLiveDashboard').length, before + 2))
  assert.deepEqual(calls.filter(call => call.name === 'MatkaLiveDashboard').at(-1)?.variables, { scope: { tenant: 'tenant-a', whitelabelId: 'tenant-a' } })
})
test('an agent subscribes with the LiveScope fields only: the server scopes the agent from its session', async () => {
  // LiveScope defines tenant, whitelabelId, windowMins and matkaType; an agentId made GraphQL refuse both
  // subscriptions for every agent ("Field \"agentId\" is not defined by type \"LiveScope\"").
  useAuthStore.setState({ agent: { id: 'agent-301' } as never, agentPermissions: [], permissions: [] })
  workspace(); await screen.findByRole('heading', { name: 'Top Matkas' })
  const subscriptions = calls.filter(call => call.name === 'MatkaLiveDashboard' || call.name === 'MatkaPlayerEvents')
  assert.deepEqual([...new Set(subscriptions.map(call => call.name))].sort(), ['MatkaLiveDashboard', 'MatkaPlayerEvents'])
  for (const call of subscriptions) assert.deepEqual(call.variables, { scope: { tenant: 'tenant-a', whitelabelId: 'tenant-a' } })
})
test('changing scope while paused clears old snapshot/history and resumes the newly selected tenant', async () => {
  const view = workspace(); await screen.findByRole('heading', { name: 'Top Matkas' })
  fireEvent.click(await menuItem('Auto-refresh', 'menuitemcheckbox')); await screen.findByText('Dashboard and activity streams paused')
  scope.tenant = 'tenant-b'; await act(async () => { view.updateScope() })
  await screen.findByText('Resume streams to load this scope.')
  assert.equal(Boolean(screen.queryByRole('heading', { name: 'Top Matkas' })), false)
  fireEvent.click(screen.getByRole('button', { name: 'Resume streams' })); await screen.findByRole('heading', { name: 'Top Matkas' })
  assert.equal((calls.filter(call => call.name === 'MatkaLiveDashboard').at(-1)?.variables.scope as { tenant: string }).tenant, 'tenant-b')
})
test('view permission still gates data reads and subscription failure offers real retry', async () => {
  useAuthStore.setState({ permissions: [] }); const denied = workspace(); await screen.findByText('Access denied'); assert.equal(calls.length, 0); denied.unmount()
  useAuthStore.setState({ permissions: [{ domain: 'matka.live-analysis', actions: ['view'] }] }); const state = { fail: 'MatkaLiveDashboard' }
  workspace(<LiveAnalysisPage />, state); await screen.findByText('Live Matka data unavailable')
  state.fail = ''; fireEvent.click(screen.getByRole('button', { name: 'Retry' })); await screen.findByRole('heading', { name: 'Top Matkas' })
})
test('Bet List opens on the open bets, paginates exactly once, keeps limit/status contract, saves views and exports all filtered loaded rows', async () => {
  workspace(<BetList />); const table = await screen.findByRole('table', { name: 'Live Matka bets' }); await waitFor(() => assert.equal(within(table).getAllByRole('row').length, 21))
  // Placement stores open bets as active, so the default asks for pending and active (pending alone listed none).
  assert.deepEqual(JSON.parse(JSON.stringify(calls.find(call => call.name === 'MatkaLiveBetsPage')?.variables)), { filters: { status: ['pending', 'active'] }, offset: 0, limit: 20 })
  screen.getByText('Showing 20 of 40 bets')
  assert.equal((screen.getByRole('combobox', { name: 'Status' }) as HTMLSelectElement).selectedOptions[0].textContent, 'Open (pending + active)')
  fireEvent.click(screen.getByRole('button', { name: 'Next page' })); await waitFor(() => assert.ok(within(table).queryByText('INR 600.00'), 'the second page starts at the 21st open bet'))
  fireEvent.change(screen.getByRole('textbox', { name: 'Search Matka bets' }), { target: { value: 'Asha' } }); await waitFor(() => assert.equal(within(table).getAllByRole('row').length, 11))
  const before = calls.length; fireEvent.click(screen.getByRole('button', { name: 'Save View' })); assert.equal(useMatkaLiveStore.getState().savedViews[0].filters.searchQuery, 'Asha')
  fireEvent.click(screen.getByRole('button', { name: 'Export CSV' })); await waitFor(() => assert.ok(exported)); assert.ok(calls.length > before); assert.equal(calls.at(-1)?.variables.limit,500)
  fireEvent.change(screen.getByRole('combobox', { name: 'Status' }), { target: { value: 'active' } })
  await waitFor(() => assert.ok(calls.some(call => JSON.stringify((call.variables.filters as { status?: string[] })?.status) === '["active"]')))
})
test('Bet List asks a Super Admin with no whitelabel selected to pick one, and queries, polls and exports nothing', async () => {
  // Core mode read the platform's own tenant, which holds no bets: the list showed "0 of 0" every 5 seconds.
  const ui = useUIStore.getState()
  useAuthStore.setState({ roles: ['Super Admin'] }); useUIStore.setState({ directorMode: 'core', selectedWhitelabelId: null })
  try {
    const core = workspace(<BetList />)
    const region = await screen.findByRole('region', { name: 'Live Bet List' })
    assert.ok(within(region).getByText('Select a whitelabel'))
    assert.equal(screen.queryByRole('table', { name: 'Live Matka bets' }), null)
    assert.equal(screen.queryByRole('button', { name: 'Export CSV' }), null)
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
    assert.equal(calls.some(call => call.name === 'MatkaLiveBetsPage'), false)
    core.unmount()
    // With a site selected the same admin gets the list.
    useUIStore.setState({ directorMode: 'whitelabel', selectedWhitelabelId: 'grandwinn-com' })
    workspace(<BetList />); await screen.findByRole('table', { name: 'Live Matka bets' })
    assert.ok(calls.some(call => call.name === 'MatkaLiveBetsPage'))
  } finally {
    useAuthStore.setState({ roles: [] }); useUIStore.setState({ directorMode: ui.directorMode, selectedWhitelabelId: ui.selectedWhitelabelId })
  }
})
test('the live workspace asks a Super Admin in core mode to select a whitelabel and opens no stream', async () => {
  // Core mode subscribed for the platform's own tenant ("default"), which holds no bets: every tile read ₹0.00.
  const ui = useUIStore.getState()
  useAuthStore.setState({ roles: ['Super Admin'] }); useUIStore.setState({ directorMode: 'core', selectedWhitelabelId: null })
  try {
    const core = workspace()
    assert.ok(await screen.findByText('Select a whitelabel'))
    assert.equal(screen.getByRole('heading', { level: 1 }).textContent, 'Live Matka Intelligence')
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
    assert.equal(calls.length, 0, 'no dashboard, activity or tab request')
    assert.equal(screen.queryAllByRole('tab').length, 0)
    core.unmount()
    // With a site selected the same admin gets the workspace and its streams, as whitelabel admins and agents always do.
    useUIStore.setState({ directorMode: 'whitelabel', selectedWhitelabelId: 'grandwinn-com' })
    workspace(); await screen.findByRole('heading', { name: 'Top Matkas' })
    assert.ok(calls.some(call => call.name === 'MatkaLiveDashboard'))
    assert.ok(calls.some(call => call.name === 'MatkaPlayerEvents'))
  } finally {
    useAuthStore.setState({ roles: [] }); useUIStore.setState({ directorMode: ui.directorMode, selectedWhitelabelId: ui.selectedWhitelabelId })
  }
})
test('Top Players retains every original column and ranking changes without changing the query', async () => {
  workspace(<TopPlayersTable />); const table = await screen.findByRole('table', { name: 'Top Matka players' }); await within(table).findByText('Dev Patel')
  assert.equal(within(table).getAllByRole('columnheader').length, 9)
  within(within(table).getAllByRole('row')[1]).getByText('Dev Patel')
  const before = calls.length; fireEvent.click(within(screen.getByRole('group', { name: 'Player ranking' })).getByRole('button', { name: 'Exposure' }))
  // MAT-13: exposure is the potential win less the stake (8× the stake on these 9× bets, never the stake less the win,
  // which was 0 for everyone), so Dev Patel's largest stake is also the largest exposure: (27900 - 3100) converted ×2
  const first = within(table).getAllByRole('row')[1]; within(first).getByText('Dev Patel'); within(first).getByText('INR 49600.00')
  // every player has 10 open bets, so ranking by bets keeps the order the bets came in: Asha Sharma leads
  fireEvent.click(within(screen.getByRole('group', { name: 'Player ranking' })).getByRole('button', { name: 'Bets' }))
  within(within(table).getAllByRole('row')[1]).getByText('Asha Sharma'); assert.equal(calls.length, before)
})
test('Risk Analytics retains liquidity and overall-score memo calculations and identifies estimates', () => {
  render(<RiskAnalyticsDashboard kpis={matkaDashboardFixture.kpis} breakdown={matkaDashboardFixture.breakdown} />)
  screen.getByText('Estimated risk indicators'); screen.getByText('37'); screen.getByText('INR 40000.00'); screen.getByText('80.0%')
})
test('Risk Analytics without wagers says so instead of spinning forever', () => {
  render(<RiskAnalyticsDashboard kpis={matkaDashboardFixture.kpis} breakdown={{ byMatka: [] }} />)
  screen.getByText('No risk data yet'); assert.equal(screen.queryByRole('status'), null)
})
async function fillTestBet(count = '2') {
  const matka = await screen.findByRole('combobox', { name: /^Matka\s*\*?$/ })
  fireEvent.click(matka); fireEvent.keyDown(matka, { key: 'ArrowDown' }); fireEvent.click(await screen.findByRole('option', { name: 'Kalyan (KAL)' }))
  fireEvent.change(screen.getByLabelText(/^Bet Numbers/), { target: { value: '123' } })
  fireEvent.change(screen.getByLabelText(/^Count/), { target: { value: count } })
  fireEvent.change(screen.getByLabelText('Potential Win'), { target: { value: '0' } })
}
test('test creation validates, preserves exact payload including zero and submits a batch only once', async () => {
  workspace(<TestBetsPanel />); fireEvent.click(screen.getByRole('button', { name: 'Place test bet(s)' })); await screen.findByText('Please enter Bet Numbers'); assert.equal(calls.filter(call => call.name === 'CreateTestMatkaBet').length, 0)
  await fillTestBet(); await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Place test bet(s)' })); fireEvent.click(screen.getByRole('button', { name: 'Place test bet(s)' })) })
  await waitFor(() => assert.equal((screen.getByLabelText(/^Bet Numbers/) as HTMLInputElement).value, ''))
  const writes = calls.filter(call => call.name === 'CreateTestMatkaBet'); assert.equal(writes.length, 2)
  assert.deepEqual(writes[0].variables, { input: { userId: 1, matkaId: 'matka-0', matkaType: 'worli', marketName: 'OPEN', marketSession: undefined, bidType: 'single', betNumbers: '123', betAmount: 100, payoutMultiplier: 9, potentialWin: 0, status: undefined } })
})
test('test creation rejects server errors without clearing drafts or claiming a completed batch', async () => {
  workspace(<TestBetsPanel />, { refused: true }); await fillTestBet('1'); fireEvent.click(screen.getByRole('button', { name: 'Place test bet(s)' })); await screen.findByText('Test bet refused')
  assert.equal((screen.getByLabelText(/^Bet Numbers/) as HTMLInputElement).value, '123')
})
test('partial test creation explains the committed count before allowing an operator to retry', async () => {
  workspace(<TestBetsPanel />, { failAfter: 1 }); await fillTestBet(); fireEvent.click(screen.getByRole('button', { name: 'Place test bet(s)' })); await screen.findByText(/1 test bet\(s\) were created before the remaining request failed/)
  assert.equal((screen.getByLabelText(/^Bet Numbers/) as HTMLInputElement).value, '123'); assert.equal(calls.filter(call => call.name === 'CreateTestMatkaBet').length, 2)
})
