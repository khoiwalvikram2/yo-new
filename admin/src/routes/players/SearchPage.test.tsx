import assert from 'node:assert/strict'
import { afterEach, beforeEach, test, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within, cleanup } from '@testing-library/react'
import { ApolloLink, InMemoryCache, Observable, type FetchResult } from '@apollo/client'
import { MockedProvider } from '@apollo/client/testing'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import { useAuthStore } from '@/shared/core/authStore'
import { useModuleAccessStore } from '@/shared/core/moduleAccessStore'
import { usePlayersUiStore } from '@/state/playersUiStore'
import { chipAccountFixture, chipPoolFixture } from '@/modules/chips/chipTestKit'
import { playersSearchResponse, type SearchFixtureOptions } from '../../../test/playersSearchPreviewData'
import PlayersSearchPage from './SearchPage'
import { pickCalendarRange } from '@/ui/testing/calendarRange'
import { PageHeaderSlotContext, type PageHeaderSlotValue } from '@/ui/components/pageHeaderSlot'
// The credit players' chips (spec 2026-11-02 §7: Player.chips), added to the fixture's rows here.
const CREDIT_CHIPS: Record<string, ReturnType<typeof chipAccountFixture>> = {
  'wl-credit-1': chipAccountFixture({ accountType: 'PLAYER', id: 'wl-credit-1', username: 'wlcredit', parentAgentId: null, playerType: 'WHITELABEL_CREDIT', balance: 1200, exposure: 10, available: 1190 }),
  'agent-credit-1': chipAccountFixture({ accountType: 'PLAYER', id: 'agent-credit-1', username: 'agentcredit', parentAgentId: 'agent-1', playerType: 'AGENT_CREDIT', balance: 700, exposure: 10, available: 690 }),
}
// The two reads that carry Player.chips: the list's rows and the drawer's user.
interface ChipsCarrier { id: string | number; chips?: ReturnType<typeof chipAccountFixture> | null }
interface ChipsReadData { usersPage?: { items?: ChipsCarrier[] | null } | null; user?: ChipsCarrier | null }
function withChips(name: string, result: FetchResult): FetchResult {
  const data = result.data as ChipsReadData | null | undefined
  if (name === 'UsersPage') for (const item of data?.usersPage?.items ?? []) item.chips = CREDIT_CHIPS[String(item.id)] ?? null
  if (name === 'DrawerUser' && data?.user) data.user.chips = CREDIT_CHIPS[String(data.user.id)] ?? null
  return result
}
function chipsAnswer(name: string, variables: Record<string, unknown>): FetchResult | null {
  const agents = (payload: Record<string, unknown>) => ({ data: { agents: { __typename: 'AgentsQuery', ...payload } } })
  if (name === 'ChipAccount') return agents({ chipAccount: CREDIT_CHIPS[String(variables.accountId)] ?? null })
  if (name === 'ChipPool') return agents({ chipPool: chipPoolFixture() })
  return null
}
const mocks = vi.hoisted(() => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn() }, excel: vi.fn<(...args: unknown[]) => Promise<void>>(() => Promise.resolve()) }))
vi.mock('@/shared/services/notification', () => ({ notify: mocks.notify }))
vi.mock('./utils/exportPlayerList', () => ({ exportPlayerListToExcel: mocks.excel }))
vi.mock('@/shared/core/CurrencyContext', () => ({ useCurrency: () => ({ convertFromWhitelabelCurrency: (value: number) => value * 2, getCurrencySymbol: () => '₹', formatAmount: (value: number) => '₹' + Number(value).toFixed(2) }) }))
let options: SearchFixtureOptions
// An agent's hierarchy by parent id, for the agent filter (AgentSubtreeChildren).
let subtree: Record<string, Array<{ id: string; username: string; levelIndex: number; status: string }>> = {}
function subtreeResponse(parentAgentId: string) {
  const items = (subtree[parentAgentId] ?? []).map(item => ({ __typename: 'AgentAccount', schemeType: 'SHARING', parentAgentId, ...item }))
  return { data: { agents: { __typename: 'AgentsQuery', agentsPage: { __typename: 'AgentsPageResult', items } } } }
}
let calls: { name: string; variables: Record<string, unknown>; context: Record<string, unknown> }[]
// The list answers with no rows (the view's empty state).
let emptyList = false
function emptied(name: string, result: FetchResult): FetchResult {
  const data = result.data as { usersPage?: { items?: unknown[] | null; total?: number } | null } | null | undefined
  if (emptyList && name === 'UsersPage' && data?.usersPage) { data.usersPage.items = []; data.usersPage.total = 0 }
  return result
}
const adminPermissions = [
  { domain: 'players.list', actions: ['view'] }, { domain: 'players.profile', actions: ['update'] }, { domain: 'players.wallet', actions: ['view'] },
  { domain: 'players.credit', actions: ['view'] }, { domain: 'players.specialBonus', actions: ['create'] },
  { domain: 'players.move-agent', actions: ['execute'] },
]
function Location() { return <output aria-label="Route">{useLocation().search}</output> }
function page(route = '/players/search', slot?: (value: PageHeaderSlotValue | null) => void) {
  const currentCalls = calls; const fixtureOptions = options
  const link = new ApolloLink(operation => new Observable(observer => {
    currentCalls.push({ name: operation.operationName, variables: JSON.parse(JSON.stringify(operation.variables)) as Record<string, unknown>, context: operation.getContext() })
    queueMicrotask(() => { try { observer.next(operation.operationName === 'AgentSubtreeChildren' ? subtreeResponse(String(operation.variables.parentAgentId)) : chipsAnswer(operation.operationName, operation.variables) ?? emptied(operation.operationName, withChips(operation.operationName, playersSearchResponse(operation, fixtureOptions)))); observer.complete() } catch (cause) { observer.error(cause) } })
  }))
  const tree = <MockedProvider cache={new InMemoryCache({ typePolicies: { Query: { fields: { agents: { merge: true } } } } })} link={link}><MemoryRouter initialEntries={[route]}><Location /><Routes><Route path="/players/search" element={<PlayersSearchPage />} /><Route path="*" element={<div>Destination page</div>} /></Routes></MemoryRouter></MockedProvider>
  return render(slot ? <PageHeaderSlotContext.Provider value={{ set: slot }}>{tree}</PageHeaderSlotContext.Provider> : tree)
}

const AGENT = { id: 'agent-1', username: 'Partner', tenantId: 'preview', phone: null, parentAgentId: null, levelIndex: 1, status: 'ACTIVE', allowedDomains: [], tallyEnabled: false, tallyDomains: [], createdAt: '' }
async function list() { return screen.findByRole('table', { name: 'Players' }) }
async function choose(label: string, text: string) {
  const input = screen.getByRole('combobox', { name: label })
  await waitFor(() => assert.equal((input as HTMLInputElement).disabled, false))
  fireEvent.change(input, { target: { value: text } }); fireEvent.keyDown(input, { key: 'ArrowDown' })
  fireEvent.click(await screen.findByRole('option', { name: text }))
}
/** A player's row, found by the name the row leads with. */
function row(name: string) { return within(screen.getByRole('table', { name: 'Players' })).getByRole('button', { name }).closest('tr') as HTMLElement }
/** The text of one cell, by its column header. */
function cell(name: string, column: string) {
  const headers = within(screen.getByRole('table', { name: 'Players' })).getAllByRole('columnheader').map(h => h.textContent)
  return (row(name).querySelectorAll('td')[headers.indexOf(column)] as HTMLElement).textContent ?? ''
}
function headers() { return within(screen.getByRole('table', { name: 'Players' })).getAllByRole('columnheader').map(h => h.textContent) }
async function rowMenu(id: string) { fireEvent.click(screen.getByRole('button', { name: 'More actions for ' + id })); return screen.findByRole('menu') }
async function pick(id: string, item: string) { fireEvent.click(within(await rowMenu(id)).getByRole('menuitem', { name: item })) }
async function drawer(name = 'Preview regular') {
  fireEvent.click(screen.getByRole('button', { name }))
  return screen.findByRole('dialog', { name: 'Player Actions' })
}
beforeEach(() => {
  options = {}; calls = []; subtree = {}; emptyList = false; vi.clearAllMocks()
  useAuthStore.setState({ permissions: adminPermissions, agent: undefined, agentPermissions: [], roles: [] })
  usePlayersUiStore.setState({ drawer: { open: false, activeUserId: null, openSection: 'account' }, selectedUser: null, profileFilters: {} })
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(() => Promise.resolve()) } })
})
afterEach(() => { useModuleAccessStore.getState().setModulesOff([]) })
test('denied admin makes no queries; agents bypass the list guard', async () => {
  useAuthStore.setState({ permissions: [] }); const view = page(); screen.getByText('Access denied'); assert.equal(calls.length, 0); view.unmount()
  useAuthStore.setState({ agent: { ...AGENT, schemeType: 'COMMISSION' } })
  page(); await list(); assert.equal(Boolean(screen.queryByRole('tablist', { name: 'Player group' })), false)
  const menu = await rowMenu('regular-1')
  assert.equal(Boolean(within(menu).queryByRole('menuitem', { name: 'Adjust balance' })), false); assert.equal(Boolean(within(menu).queryByRole('menuitem', { name: 'Update remark' })), false)
})
test('the toolbar reads "Players · People · N players" with Add Player its one main button; Fullscreen and Export sit in its "…" menu', async () => {
  const heads: (PageHeaderSlotValue | null)[] = []
  const view = page('/players/search', value => { heads.push(value) }); await list()
  await waitFor(() => assert.equal(heads.at(-1)?.sub, 'People · 80 players'))
  assert.equal(heads.at(-1)?.title, 'Players')
  view.unmount(); cleanup()
  // Without the shell's toolbar the head draws itself: Add Player, then a "…" with the page's secondary actions.
  page(); await list()
  assert.ok(screen.getByRole('link', { name: 'Add Player' }))
  assert.equal(screen.queryByRole('button', { name: 'Fullscreen' }), null); assert.equal(screen.queryByRole('button', { name: 'Export Excel' }), null)
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
  const menu = await screen.findByRole('menu')
  assert.deepEqual(within(menu).getAllByRole('menuitem').map(item => item.textContent), ['Fullscreen', 'Export Excel'])
  const requestFullscreen = vi.fn(() => Promise.resolve()); HTMLElement.prototype.requestFullscreen = requestFullscreen
  fireEvent.click(within(menu).getByRole('menuitem', { name: 'Fullscreen' })); assert.equal(requestFullscreen.mock.calls.length, 1)
})
test("one stat strip holds today's four figures with no icon tiles; the credit view shows its chips figures", async () => {
  const view = page(); await list()
  const strip = screen.getByRole('group', { name: 'Players summary' })
  await waitFor(() => assert.match(strip.textContent ?? '', /Total players80/))
  for (const text of ['70 active, 10 issues', 'Total balance', 'Bonus ₹200', 'Active rate', '88%', '70 of 80', 'Exposure', '₹100', '5 at risk']) assert.ok(strip.textContent?.includes(text), text)
  assert.equal(strip.querySelectorAll('svg').length, 0, 'no icon tiles')
  view.unmount(); cleanup()
  page('/players/search?playerType=CREDIT'); await list()
  const credit = screen.getByRole('group', { name: 'Players summary' })
  await waitFor(() => assert.match(credit.textContent ?? '', /Credit players80/))
  for (const text of ['Balance', 'Exposure ₹100', 'Active rate', 'Attention']) assert.ok(credit.textContent?.includes(text), text)
  // Owner 2026-12-13: no credit reference, so no Credit ref or Ref P/L figure.
  for (const text of ['Credit ref', 'Ref P/L', 'Owes upline']) assert.equal(credit.textContent?.includes(text), false, text)
})
test('rows read one line a cell: name and @username, status, balance with its bonus, deposits, withdrawals and P/L', async () => {
  page(); await list()
  assert.deepEqual(headers(), ['Player', 'Status', 'Balance', 'Deposits', 'Withdrawals', 'P/L', 'Actions'])
  await waitFor(() => assert.equal(cell('Preview regular', 'Deposits'), '₹2,000.00'))
  assert.equal(cell('Preview regular', 'Player'), 'Preview regular@regular')
  assert.equal(cell('Preview regular', 'Status'), 'Active')
  assert.equal(cell('Preview regular', 'Balance'), '₹1,000.00Bonus ₹40.00')
  assert.equal(cell('Preview regular', 'Withdrawals'), '₹200.00')
  assert.equal(cell('Preview regular', 'P/L'), '−₹100.00')
  // A credit row has no cash flows; its balance is its chips.
  assert.equal(cell('Preview whitelabel credit', 'Deposits'), '—')
  assert.equal(cell('Preview whitelabel credit', 'Balance'), '₹1,200.00Chips')
  // Phone, remark, counts, VIP and trend words left the row for the drawer; one "…" is the row's only icon button.
  for (const text of [/Phone/, /Remark/, /D: /, /Gold/, /bets/]) assert.equal(within(row('Preview regular')).queryByText(text), null, String(text))
  assert.deepEqual(within(row('Preview regular')).getAllByRole('button').map(b => b.getAttribute('aria-label') ?? b.textContent), ['Preview regular', 'More actions for regular-1'])
  const menu = await rowMenu('regular-1')
  assert.deepEqual(within(menu).getAllByRole('menuitem').map(item => item.textContent), ['View profile', 'Adjust balance', 'Special bonus', 'Update remark'])
  fireEvent.click(within(menu).getByRole('menuitem', { name: 'View profile' })); await screen.findByText('Destination page')
})
test('an empty view says so in the kit\'s empty state, in the table', async () => {
  emptyList = true; page(); await list()
  assert.equal((await screen.findByText('No players found')).tagName, 'P')
})
test('a row opens the details drawer, which holds what left the row: contact, VIP, agent, counts, activity', async () => {
  page(); await list()
  fireEvent.click(row('Preview commission').querySelectorAll('td')[2] as HTMLElement)
  const d = await screen.findByRole('dialog', { name: 'Player Actions' })
  const details = within(d).getByRole('region', { name: 'Player details' })
  for (const text of ['@commission', '9000000004', 'Gold', 'Preview partner', '5 deposits, 2 manual', '1 withdrawal, 3 manual', 'GGR', '20', 'Turnover', 'Commission']) assert.ok(details.textContent?.includes(text), text)
  fireEvent.click(within(details).getByRole('button', { name: 'Copy phone' }))
  await waitFor(() => assert.equal((navigator.clipboard.writeText as ReturnType<typeof vi.fn>).mock.calls[0][0], '9000000004'))
  // The drawer carries the row's actions too, for phones, whose card rows have no menu.
  for (const name of ['View profile', 'Adjust balance', 'Special bonus', 'Update remark']) assert.ok(within(d).getByRole('button', { name }), name)
})
test('the Insights disclosure keeps the recent registrations and high-value players closed until asked for', async () => {
  page(); await list(); await act(async () => { await new Promise(resolve => setTimeout(resolve, 400)) })
  assert.equal(calls.some(c => c.name === 'RecentRegistrations' || c.name === 'HighValuePlayers'), false)
  fireEvent.click(screen.getByRole('button', { name: /Insights/ }))
  await screen.findByText('Preview high-value player')
  assert.ok(calls.some(c => c.name === 'RecentRegistrations'))
})
test('URL/admin scope, agent filtering and group changes preserve backend variables and reset selected agent', async () => {
  page('/players/search?playerType=CREDIT'); await list()
  assert.deepEqual(calls.find(c => c.name === 'UsersPage')?.variables, { parentType: 'CREDIT', offset: 0, limit: 10 })
  await choose('Filter by agent', 'Preview partner')
  await waitFor(() => assert.equal(calls.filter(c => c.name === 'UsersPage').at(-1)?.variables.agentId, 'agent-1'))
  fireEvent.click(screen.getByRole('tab', { name: 'Direct' }))
  await waitFor(() => assert.deepEqual(calls.filter(c => c.name === 'UsersPage').at(-1)?.variables, { parentType: 'DIRECT', offset: 0, limit: 10 }))
  assert.equal(Boolean(screen.queryByRole('combobox', { name: 'Filter by agent' })), false)
  assert.equal(screen.getByLabelText('Route').textContent, '?playerType=DIRECT')
})
test('sharing and credit agents map Direct/Sub-Agent views to onlyDirect; their scheme controls columns', async () => {
  for (const schemeType of ['SHARING','CREDIT']) {
    useAuthStore.setState({ agent: { ...AGENT, schemeType }, permissions: [] })
    const view = page(); await list()
    fireEvent.click(screen.getByRole('tab', { name: 'Direct' }))
    await waitFor(() => assert.deepEqual(calls.filter(c => c.name === 'UsersPage').at(-1)?.variables, { onlyDirect: true, offset: 0, limit: 10 }))
    fireEvent.click(screen.getByRole('tab', { name: 'Sub-agent' }))
    await waitFor(() => assert.deepEqual(calls.filter(c => c.name === 'UsersPage').at(-1)?.variables, { onlyDirect: false, offset: 0, limit: 10 }))
    // A CREDIT agent's players are on chips: their Balance, no cash Deposits/Withdrawals, and (owner 2026-12-13) no
    // Credit ref or Ref P/L column.
    assert.equal(headers().includes('Credit ref'), false)
    assert.equal(headers().includes('Ref P/L'), false)
    assert.equal(headers().includes('Deposits'), schemeType === 'SHARING')
    assert.ok(headers().includes('Balance')); assert.equal(headers().includes('Settlement'), false)
    view.unmount(); cleanup(); calls = []
  }
})
test('search minimum, balance/status/type and IST custom range filters retain exact values; paging stays server-side', async () => {
  page(); await list()
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search players' }), { target: { value: 'x' } })
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 350)) })
  assert.ok(calls.filter(c => c.name === 'UsersPage').every(c => c.variables.query === undefined))
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search players' }), { target: { value: 'xy' } })
  fireEvent.change(screen.getByRole('combobox', { name: 'Status' }), { target: { value: 'suspended' } })
  fireEvent.change(screen.getByRole('combobox', { name: 'Balance' }), { target: { value: '100-1000' } })
  fireEvent.change(screen.getByRole('combobox', { name: 'Player type' }), { target: { value: 'WHITELABEL_CREDIT' } })
  fireEvent.click(screen.getByRole('button', { name: 'Registration: All time' }))
  const registration = screen.getByRole('dialog', { name: 'Registration' })
  pickCalendarRange(registration, '2026-10-01', '2026-10-09')
  fireEvent.click(within(registration).getByRole('button', { name: 'Apply' }))
  await waitFor(() => assert.deepEqual(calls.filter(c => c.name === 'UsersPage').at(-1)?.variables, { query: 'xy', status: 'SUSPENDED', balanceMin: 100, balanceMax: 1000, registeredFrom: '2026-09-30T18:30:00.000Z', registeredTo: '2026-10-09T18:29:59.999Z', playerType: 'WHITELABEL_CREDIT', offset: 0, limit: 10 }))
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
  await waitFor(() => assert.equal(calls.filter(c => c.name === 'UsersPage').at(-1)?.variables.offset, 10))
  fireEvent.change(screen.getByRole('combobox', { name: 'Rows per page:' }), { target: { value: '20' } })
  await waitFor(() => assert.equal(calls.filter(c => c.name === 'UsersPage').at(-1)?.variables.limit, 20))
  assert.equal(calls.filter(c => c.name === 'UsersPage').at(-1)?.variables.offset, 0)
})
test('a link with ?search= (the global search "See all Players") opens the list already filtered by the term', async () => {
  page('/players/search?search=vfypsh'); await list()
  assert.equal((screen.getByRole('searchbox', { name: 'Search players' }) as HTMLInputElement).value, 'vfypsh')
  // The first list request already carries it: no unfiltered page first.
  assert.equal(calls.find(c => c.name === 'UsersPage')?.variables.query, 'vfypsh')
})
test('wallet figures are converted/masked and Export Excel writes the whole filtered list', async () => {
  page(); await list(); await waitFor(() => assert.equal(cell('Preview regular', 'Balance'), '₹1,000.00Bonus ₹40.00'))
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
  fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Export Excel' })); await waitFor(() => assert.equal(mocks.excel.mock.calls.length, 1))
  // Every row of the list (the fixture's total is 80, served 5 a request), with its stats, and a title that counts them.
  const [exported, count] = mocks.excel.mock.calls[0] as [Array<{ stats?: unknown }>, number]
  assert.equal(exported.length, 80); assert.equal(count, 80); assert.ok(exported.every(row => row.stats), 'every exported row carries its stats')
  const exportPages = calls.filter(c => c.name === 'UsersPage' && c.variables.limit === 100)
  assert.equal(exportPages.length, 16); assert.deepEqual(exportPages.slice(0, 2).map(c => c.variables.offset), [0, 5])
  cleanup(); calls = []; useAuthStore.setState({ permissions: [{ domain: 'players.list', actions: ['view'] }] }); page(); await list()
  assert.equal(Boolean(within(await rowMenu('regular-1')).queryByRole('menuitem', { name: 'Special bonus' })), false)
  assert.equal(cell('Preview regular', 'Balance'), '••••'); assert.equal(cell('Preview regular', 'Deposits'), '••••')
})
test('account switches and force logout confirmation preserve exact mutations and UI context', async () => {
  page(); await list(); const d = await drawer()
  fireEvent.click(within(d).getByRole('switch', { name: 'Account Active' }))
  await waitFor(() => assert.ok(calls.some(c => c.name === 'SetUserStatus' && JSON.stringify(c.variables) === '{"id":"regular-1","status":"INACTIVE"}')))
  fireEvent.click(within(d).getByRole('switch', { name: 'Suspended' }))
  await waitFor(() => assert.ok(calls.some(c => c.name === 'SetUserStatus' && c.variables.status === 'SUSPENDED')))
  fireEvent.click(within(d).getByRole('switch', { name: 'Password Reset' }))
  await waitFor(() => assert.ok(calls.some(c => c.name === 'SetRequirePasswordReset' && c.variables.require === true)))
  fireEvent.click(within(d).getByRole('button', { name: 'Logout' }))
  assert.equal(calls.some(c => c.name === 'ForceLogout'), false)
  const confirm = await screen.findByRole('alertdialog', { name: 'Force logout all sessions?' })
  fireEvent.click(within(confirm).getByRole('button', { name: 'Confirm' }))
  await waitFor(() => assert.ok(calls.some(c => c.name === 'ForceLogout' && c.variables.id === 'regular-1')))
  assert.equal(calls.find(c => c.name === 'ForceLogout')?.context.uiToast, 'message')
})
test('all seven limits, betting domains and wallet/bonus controls preserve nullable inputs and optimistic workflows', async () => {
  page(); await list(); const d = await drawer()
  fireEvent.click(within(d).getByRole('button', { name: 'Limits' }))
  await waitFor(() => assert.equal((screen.getByRole('textbox', { name: 'Daily Limit' }) as HTMLInputElement).value, '10000'))
  fireEvent.change(screen.getByRole('textbox', { name: 'Daily Limit' }), { target: { value: '' } }); fireEvent.change(screen.getByRole('textbox', { name: 'Sports' }), { target: { value: '42' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save All Limits' }))
  await waitFor(() => assert.deepEqual(calls.find(c => c.name === 'UpsertPlayerLimits')?.variables.input, { userId: 'regular-1', dailyStakeLimit: null, weeklyStakeLimit: 20000, exposureCapOverride: 5000, cooldownSeconds: 5, maxBetSports: 42, maxBetCasino: 500, maxBetMatka: 100 }))
  fireEvent.click(within(d).getByRole('button', { name: 'Betting Controls' }))
  fireEvent.click(screen.getByRole('switch', { name: 'Casino Betting Allowed' }))
  await waitFor(() => assert.deepEqual(calls.find(c => c.name === 'SetUserDomainBets')?.variables, { id: 'regular-1', casino: false }))
  fireEvent.click(within(d).getByRole('button', { name: 'Wallet & Bonus' }))
  fireEvent.click(screen.getByRole('switch', { name: 'Withdrawal Lock' })); fireEvent.click(screen.getByRole('switch', { name: 'Bonus Eligibility' }))
  await waitFor(() => assert.deepEqual(calls.find(c => c.name === 'SetWithdrawalLock')?.variables, { id: 'regular-1', lock: true }))
  assert.deepEqual(calls.find(c => c.name === 'SetUserBonusAllowed')?.variables, { id: 'regular-1', allow: false })
})
test('VIP manual tier and Automatic both go through setUserVipTier', async () => {
  useAuthStore.setState({ permissions: [...adminPermissions, { domain: 'players.vip', actions: ['view', 'update'] }] })
  page(); await list(); const d = await drawer()
  fireEvent.click(within(d).getByRole('button', { name: 'VIP Tier' }))
  await choose('VIP Tier', 'Platinum (L2)')
  await waitFor(() => assert.deepEqual(calls.find(c => c.name === 'SetUserVipTier')?.variables, { id: 'regular-1', vipTierId: 'vip-2' }))
  await choose('VIP Tier', 'Automatic — monthly approved deposits')
  await waitFor(() => assert.deepEqual(calls.filter(c => c.name === 'SetUserVipTier').at(-1)?.variables, { id: 'regular-1', vipTierId: null }))
  assert.equal(calls.some(c => c.name === 'AdjustPlayerVipTier'), false)
})
test('credit players get no VIP tier section', async () => {
  useAuthStore.setState({ permissions: [...adminPermissions, { domain: 'players.vip', actions: ['view', 'update'] }] })
  page(); await list(); const d = await drawer('Preview whitelabel credit')
  assert.equal(within(d).queryByRole('button', { name: 'VIP Tier' }), null)
})
test('deposit/withdrawal send signed amounts, bonus flags and trimmed audit reason; refusal preserves draft', async () => {
  page(); await list(); await pick('regular-1', 'Adjust balance')
  const d = await screen.findByRole('dialog', { name: 'Adjust Balance' })
  fireEvent.click(within(d).getByRole('button', { name: 'Deposit' })); within(d).getByText('Please enter a valid amount')
  fireEvent.change(screen.getByRole('textbox', { name: 'Deposit Amount' }), { target: { value: '25' } })
  fireEvent.change(screen.getByRole('textbox', { name: 'Reason' }), { target: { value: ' Manual correction ' } })
  fireEvent.click(screen.getByRole('checkbox', { name: 'Apply bonus if eligible campaign is active' }))
  options.refuseMutation = 'AdjustWallet'; await act(async () => { fireEvent.click(within(d).getByRole('button', { name: 'Deposit' })) })
  await within(d).findByText('Preview mutation refused'); assert.equal((screen.getByRole('textbox', { name: 'Reason' }) as HTMLTextAreaElement).value, ' Manual correction ')
  options.refuseMutation = undefined; await act(async () => { fireEvent.click(within(d).getByRole('button', { name: 'Deposit' })) }); await waitFor(() => assert.equal(Boolean(screen.queryByRole('dialog')), false))
  // The reason is a mutation argument (the server stores it with the ledger and audit rows), not client context.
  const deposit = calls.find(c => c.name === 'AdjustWallet')!; assert.deepEqual(deposit.variables, { userId: 'regular-1', amount: 25, applyBonus: true, reason: 'Manual correction' }); assert.equal(deposit.context.meta, undefined)
  await pick('regular-1', 'Adjust balance'); fireEvent.click(screen.getByRole('tab', { name: 'Withdrawal' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Withdrawal Amount' }), { target: { value: '10' } }); fireEvent.change(screen.getByRole('textbox', { name: 'Reason' }), { target: { value: 'Return funds' } })
  fireEvent.click(screen.getByRole('button', { name: 'Withdraw' })); await waitFor(() => assert.deepEqual(calls.filter(c => c.name === 'AdjustWallet').at(-1)?.variables, { userId: 'regular-1', amount: -10, reason: 'Return funds' }))
})
test('a withdrawal above the balance keeps the typed amount, warns and is not sent', async () => {
  page(); await list(); await pick('regular-1', 'Adjust balance')
  const d = await screen.findByRole('dialog', { name: 'Adjust Balance' }); fireEvent.click(within(d).getByRole('tab', { name: 'Withdrawal' }))
  const amount = within(d).getByRole('textbox', { name: 'Withdrawal Amount' }) as HTMLInputElement
  // 495 is within the cash (500) but above what a withdrawal may take, the cash less its exposure (10): the server's rule.
  fireEvent.change(amount, { target: { value: '495' } }); fireEvent.blur(amount); fireEvent.change(within(d).getByRole('textbox', { name: 'Reason' }), { target: { value: 'Chargeback' } })
  assert.equal(amount.value.replace(/,/g, ''), '495', 'the typed amount is not clamped to the balance')
  assert.ok(within(d).queryAllByText('Withdrawal amount exceeds available balance').length > 0, 'the warning shows while the amount is above the available balance')
  await act(async () => { fireEvent.click(within(d).getByRole('button', { name: 'Withdraw' })) })
  assert.equal(calls.some(c => c.name === 'AdjustWallet'), false, 'nothing is sent')
  assert.ok(Boolean(screen.queryByRole('dialog', { name: 'Adjust Balance' })), 'the dialog stays open')
})
test('credit rows show their chips (no credit reference or Ref P/L); the admin moves chips for whitelabel credit players only', async () => {
  useAuthStore.setState({ permissions: [...adminPermissions, { domain: 'agents.credit', actions: ['update'] }] })
  const view = page('/players/search?playerType=CREDIT'); await list()
  // Chips are shown in the whitelabel's currency, unconverted, as the server keeps them.
  assert.equal(cell('Preview whitelabel credit', 'Balance'), '₹1,200.00Chips')
  assert.equal(cell('Preview agent credit', 'Balance'), '₹700.00Chips')
  assert.deepEqual(headers(), ['Player', 'Status', 'Balance', 'P/L', 'Actions'])
  for (const text of [/Limit:/, /Used:/, /Pending:/]) assert.equal(within(row('Preview whitelabel credit')).queryByText(text), null, String(text))
  // A whitelabel credit player's direct parent is the admin: D / W in its menu. An agent credit player's is its agent.
  const wl = await rowMenu('wl-credit-1')
  for (const name of ['Deposit chips', 'Withdraw chips']) assert.ok(within(wl).getByRole('menuitem', { name }), name)
  assert.equal(within(wl).queryByRole('menuitem', { name: 'Set credit reference' }), null)
  fireEvent.keyDown(wl, { key: 'Escape' })
  const own = await rowMenu('agent-credit-1')
  assert.equal(within(own).queryByRole('menuitem', { name: 'Deposit chips' }), null)
  assert.equal((within(own).getByRole('menuitem', { name: "Chips managed by the player's agent" }) as HTMLButtonElement).disabled, true)
  fireEvent.keyDown(own, { key: 'Escape' })
  await pick('wl-credit-1', 'Deposit chips')
  assert.ok(await screen.findByRole('dialog'))
  assert.equal(calls.some(c => c.name === 'AdjustPlayerCredit' || c.name === 'DepositChips'), false)
  // The old credit-limit actions are gone.
  for (const name of ['Adjust Credit wl-credit-1', 'Settle Credit wl-credit-1']) assert.equal(screen.queryByRole('button', { name }), null, name)
  view.unmount(); cleanup()
  // The mixed view keeps the cash columns; a credit row's available chips are in its drawer.
  page(); await list(); const d = await drawer('Preview whitelabel credit')
  for (const text of ['Available', '₹1190.00']) assert.ok(d.textContent?.includes(text), text)
  for (const text of ['Credit Reference', 'Ref P/L']) assert.equal(d.textContent?.includes(text), false, text)
  for (const name of ['Deposit chips', 'Withdraw chips']) assert.ok(within(d).getByRole('button', { name }), name)
  assert.equal(within(d).queryByRole('button', { name: 'Set credit reference' }), null)
})
test('special bonus and remark retain validation and refused drafts before an explicit successful save', async () => {
  page(); await list()
  // Credit players get no bonus (the server refuses them), so their rows offer none.
  for (const id of ['wl-credit-1', 'agent-credit-1']) { assert.equal(Boolean(within(await rowMenu(id)).queryByRole('menuitem', { name: 'Special bonus' })), false, id); fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' }) }
  await pick('regular-1', 'Special bonus')
  await screen.findByRole('dialog', { name: 'Grant Special Bonus' }); fireEvent.click(screen.getByRole('button', { name: 'Grant' })); screen.getByText('Please select a campaign and enter a positive amount')
  await choose('Campaign', 'Preview reward (INR)'); fireEvent.change(screen.getByRole('textbox', { name: 'Amount' }), { target: { value: '10' } })
  options.refuseMutation = 'GrantSpecialBonus'; fireEvent.click(screen.getByRole('button', { name: 'Grant' })); await screen.findByText('Preview mutation refused')
  assert.equal((screen.getByRole('textbox', { name: 'Amount' }) as HTMLInputElement).value, '10')
  options.refuseMutation = undefined; fireEvent.click(screen.getByRole('button', { name: 'Grant' })); await waitFor(() => assert.equal(Boolean(screen.queryByRole('dialog')), false))
  assert.deepEqual(calls.find(c => c.name === 'GrantSpecialBonus')?.variables.input, { playerId: 'regular-1', campaignId: 'campaign-1', amount: 10 })
  await pick('regular-1', 'Update remark'); fireEvent.change(screen.getByRole('textbox', { name: 'Remark' }), { target: { value: '   ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' })); await waitFor(() => assert.deepEqual(calls.find(c => c.name === 'UpdatePlayerRemark')?.variables, { userId: 'regular-1', remark: null }))
})
test('commission transfer validates target eligibility and requires confirmation; refusal preserves reason', async () => {
  page(); await list(); const d = await drawer('Preview commission'); fireEvent.click(within(d).getByRole('button', { name: 'Commission Information' }))
  await screen.findByText('Commission Statistics'); fireEvent.click(screen.getByRole('button', { name: 'Move to Another Agent' }))
  const move = await screen.findByRole('dialog', { name: 'Move Player to Another Agent' })
  assert.equal(Boolean(screen.queryByRole('dialog', { name: 'Player Actions' })), false)
  await choose('Select Target Agent', 'Target partner (L1)'); await within(move).findByText('All checks passed. Player can be moved.')
  assert.deepEqual(calls.find(c => c.name === 'MovePlayerPreCheck')?.variables, { playerId: 'commission-1', targetAgentId: 'agent-target' })
  fireEvent.change(screen.getByRole('textbox', { name: 'Reason' }), { target: { value: ' Approved transfer ' } }); fireEvent.click(screen.getByRole('button', { name: 'Move Player' }))
  assert.equal(calls.some(c => c.name === 'MovePlayerToAgent'), false)
  options.refuseMutation = 'MovePlayerToAgent'; fireEvent.click(screen.getByRole('button', { name: 'Yes, Move Player' })); await screen.findByText('Preview mutation refused')
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' })); assert.equal((screen.getByRole('textbox', { name: 'Reason' }) as HTMLTextAreaElement).value, ' Approved transfer ')
  options.refuseMutation = undefined; fireEvent.click(screen.getByRole('button', { name: 'Move Player' })); fireEvent.click(screen.getByRole('button', { name: 'Yes, Move Player' }))
  await waitFor(() => assert.ok(calls.filter(c => c.name === 'MovePlayerToAgent').length === 2))
  assert.deepEqual(calls.find(c => c.name === 'MovePlayerToAgent')?.variables.input, { playerId: 'commission-1', targetAgentId: 'agent-target', reason: 'Approved transfer' })
})
test('list server errors have an explicit retry without hiding unrelated account actions', async () => {
  options.failUsers = true; page(); await screen.findByText('Preview list unavailable')
  options.failUsers = false; fireEvent.click(screen.getByRole('button', { name: 'Retry' })); await list()
})

test('a CREDIT agent moves chips for its own players only; chip figures are masked without players.credit:view', async () => {
  useAuthStore.setState({ agent: { ...AGENT, schemeType: 'CREDIT' }, permissions: [], isReadOnly: false })
  const view = page(); await list()
  const own = await rowMenu('agent-credit-1')
  for (const name of ['Deposit chips', 'Withdraw chips']) assert.ok(within(own).getByRole('menuitem', { name }), name)
  fireEvent.keyDown(own, { key: 'Escape' })
  const wl = await rowMenu('wl-credit-1')
  assert.equal((within(wl).getByRole('menuitem', { name: 'Chips managed by the whitelabel' }) as HTMLButtonElement).disabled, true)
  view.unmount(); cleanup(); calls = []
  // An admin without players.credit:view sees the credit rows but not their chips.
  useAuthStore.setState({ agent: undefined, permissions: [{ domain: 'players.list', actions: ['view'] }] })
  page('/players/search?playerType=CREDIT'); await list()
  assert.equal(cell('Preview whitelabel credit', 'Balance'), '••••Chips')
})

test('sharing agents cannot submit balance adjustments through an already-open modal', async () => {
  page(); await list(); await pick('regular-1', 'Adjust balance')
  await screen.findByRole('dialog', { name: 'Adjust Balance' })
  await act(async () => { useAuthStore.setState({ agent: { ...AGENT, schemeType: 'SHARING' } }) })
  fireEvent.change(screen.getByRole('textbox', { name: 'Deposit Amount' }), { target: { value: '25' } }); fireEvent.change(screen.getByRole('textbox', { name: 'Reason' }), { target: { value: 'Restricted adjustment' } })
  fireEvent.click(screen.getByRole('button', { name: 'Deposit' })); screen.getByText('Sharing agents cannot adjust player balances')
  assert.equal(calls.some(c => c.name === 'AdjustWallet'), false)
})

test('an agent filters by any of its sub-agents (every level), not only itself', async () => {
  subtree = { 'agent-1': [{ id: 'sub-1', username: 'Sub one', levelIndex: 2, status: 'ACTIVE' }], 'sub-1': [{ id: 'grand-1', username: 'Grand one', levelIndex: 3, status: 'SUSPENDED' }] }
  useAuthStore.setState({ agent: { ...AGENT, schemeType: 'SHARING' }, permissions: [] })
  page('/players/search?playerType=SUB_AGENTS'); await list()
  await waitFor(() => assert.ok(calls.some(c => c.name === 'AgentSubtreeChildren' && c.variables.parentAgentId === 'sub-1')), { timeout: 3000 })
  assert.equal(calls.some(c => c.name === 'AgentsForPlayerFilter'), false)
  const filter = screen.getByRole('combobox', { name: 'Filter by agent' })
  fireEvent.change(filter, { target: { value: 'Grand' } }); fireEvent.keyDown(filter, { key: 'ArrowDown' })
  fireEvent.click(await screen.findByRole('option', { name: /Grand one/ }))
  await waitFor(() => assert.equal(calls.filter(c => c.name === 'UsersPage').at(-1)?.variables.agentId, 'grand-1'))
})
test('modules switched off: no agent groups, agent or referral details, bonus figures or actions (owner 2026-12-10)', async () => {
  useModuleAccessStore.getState().setModulesOff(['agents', 'bonuses', 'referrals', 'sports', 'matka'])
  page('/players/search?playerType=SHARING'); await list()
  // An agent group asked for by a link opens All.
  await waitFor(() => assert.deepEqual(calls.find(c => c.name === 'UsersPage')?.variables, { offset: 0, limit: 10 }))
  assert.deepEqual(within(screen.getByRole('tablist', { name: 'Player group' })).getAllByRole('tab').map(t => t.textContent), ['All', 'Direct'])
  await waitFor(() => assert.equal(cell('Preview regular', 'Balance'), '₹1,000.00'))
  assert.equal(Boolean(within(await rowMenu('regular-1')).queryByRole('menuitem', { name: 'Special bonus' })), false, 'no Special bonus action')
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  // A credit player's chips go with agents: its plain wallet as Balance, and no chip action or locked chips item.
  assert.equal(cell('Preview whitelabel credit', 'Balance').includes('Chips'), false)
  const wl = await rowMenu('wl-credit-1')
  assert.equal(within(wl).queryAllByRole('menuitem', { name: /chips|credit reference/i }).length, 0, 'no chip action or locked chips item')
  fireEvent.keyDown(wl, { key: 'Escape' })
  // The player type filter names credit players, which go with agents.
  assert.equal(screen.queryAllByRole('combobox', { name: 'Player type' }).length, 0, 'no Player type filter')
  // The drawer leaves out the agent and referrer.
  const d = await drawer('Preview commission')
  const details = within(d).getByRole('region', { name: 'Player details' })
  for (const term of ['Agent', 'Referred by', 'Commission', 'Turnover']) assert.equal(within(details).queryAllByText(term).length, 0, term)
})
test('agents switched off: a credit player\'s actions drawer shows its plain wallet, not chips (owner 2026-12-10)', async () => {
  useModuleAccessStore.getState().setModulesOff(['agents'])
  page(); await list(); const d = await drawer('Preview whitelabel credit')
  assert.equal(within(d).queryAllByRole('heading', { name: 'Chips' }).length, 0, 'no Chips section')
  assert.equal(within(d).queryAllByText('Credit Reference').length, 0, 'no Credit Reference figure')
  assert.equal(within(d).queryAllByRole('heading', { name: 'Wallet balance' }).length, 1, 'the plain wallet shows')
})
