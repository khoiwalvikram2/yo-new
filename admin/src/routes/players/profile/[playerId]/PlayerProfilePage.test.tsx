import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ApolloLink, InMemoryCache, Observable } from '@apollo/client'
import { MockedProvider } from '@apollo/client/testing'
import { ChangePlayerPasswordModal } from './components/ChangePlayerPasswordModal'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { CurrencyProvider } from '@/shared/core/CurrencyContext'
import { useAuthStore } from '@/shared/core/authStore'
import { useUIStore } from '@/shared/core/uiStore'
import { useModuleAccessStore } from '@/shared/core/moduleAccessStore'
import { usePlayerProfileStore } from '@/state/playerProfileStore'
import { chipAccountFixture, chipPoolFixture, chipRowFixture } from '@/modules/chips/chipTestKit'
import { pickCalendarRange } from '@/ui/testing/calendarRange'
import badge from '@/ui/components/Badge.module.css'
import { qtechRoundData } from '@/modules/qtech/qtechTestData'
import PlayerProfilePage from './index'
import { playerProfileResponse, type PlayerFixtureState } from '../../../../../test/playerProfilePreviewData'
const callbacks = vi.hoisted(() => ({ close: vi.fn(), success: vi.fn() }))
// A credit player's chips (spec 2026-11-02 §7), answered here: the profile fixture predates the chips API.
function chipsAnswer(name: string, variables: Record<string, unknown>, state: PlayerFixtureState) {
  const agents = (payload: Record<string, unknown>) => ({ data: { agents: { __typename: 'AgentsQuery', ...payload } } })
  if (name === 'ChipAccount') return agents({ chipAccount: chipAccountFixture({ accountType: 'PLAYER', id: String(variables.accountId), username: 'ananya-preview', parentAgentId: state.type === 'AGENT_CREDIT' ? 'a1' : null, playerType: state.type ?? null, balance: 12345.67, exposure: 850, available: 11495.67 }) })
  if (name === 'ChipStatement') return agents({ chipStatement: { __typename: 'ChipStatementPage', rows: [chipRowFixture({ id: 'chip1', amount: 5000, balanceBefore: 7345.67, balanceAfter: 12345.67, counterpartyType: 'whitelabel', counterpartyId: 'preview-tenant', counterpartyName: null, remark: 'Preview top-up' })], total: 1 } })
  if (name === 'ChipPool') return agents({ chipPool: chipPoolFixture() })
  return null
}
// The head's Adjust Balance and Bets History's product totals, answered here: the profile fixture has neither.
// The totals are the fixture's bets per product (two sports, one casino, one matka).
function walletAnswer(name: string, variables: Record<string, unknown>) {
  if (name === 'PlayerBetCounts') return { data: { sports: { __typename: 'PlayerBetsPage', total: 2 }, casino: { __typename: 'PlayerBetsPage', total: 1 }, matka: { __typename: 'PlayerBetsPage', total: 1 } } }
  if (name !== 'AdjustWallet') return null
  return { data: { adjustWallet: { __typename: 'Wallet', userId: String(variables.userId), balance: 12345.67 + Number(variables.amount), bonus: 2500, currency: 'INR', exposure: 850, updatedAt: '2026-10-09T10:30:00.000Z' } } }
}
// The QTech tab's first read (QT's game rounds), answered here: the profile fixture knows nothing of QTech.
function qtechAnswer(name: string) {
  if (name !== 'QtechGameRounds') return null
  return { data: { qtechGameRounds: { __typename: 'QtechRoundsPage', items: [qtechRoundData(1)], totalCount: 1, nextCursor: null } } }
}
let refused: boolean
let calls: Record<string, unknown>[]
beforeEach(() => {
  refused = false; calls = []; vi.clearAllMocks()
  usePlayerProfileStore.setState({ profiles: {} })
  useAuthStore.setState({ user: { id: 'operator1', name: 'Preview Operator' }, token: undefined, agent: undefined, roles: ['Whitelabel Admin'],
    permissions: ['players.profile', 'players.wallet', 'players.bonuses', 'players.credit', 'players.ledger', 'players.vip', 'players.referral-bonus', 'players.security-audit', 'players.sessions', 'players.notes', 'players.move-agent', 'players.responsible-gaming', 'currency.list'].map((domain) => ({ domain, actions: ['view', 'update', 'create', 'delete', 'execute', 'change-password'] })) })
})
function dialog() {
  const link = new ApolloLink((operation) => new Observable((observer) => {
    calls.push(operation.variables)
    queueMicrotask(() => { observer.next({ data: { changePlayerPassword: { success: !refused, message: refused ? 'Password change refused' : 'Password changed' } } }); observer.complete() })
  }))
  return render(<MockedProvider cache={new InMemoryCache()} link={link}><ChangePlayerPasswordModal open playerId="p1" playerName="Preview player" onClose={callbacks.close} onSuccess={callbacks.success} /></MockedProvider>)
}
function fields() {
  const modal = within(screen.getByRole('dialog', { name: 'Change player password' }))
  for (const [label, value] of [['New password', 'new-pass'], ['Confirm new password', 'new-pass'], ['Your login password', 'operator-pass']]) fireEvent.change(modal.getByLabelText(new RegExp(`^${label}\\s*\\*?$`)), { target: { value } })
}
describe('Player profile password dialog', () => {
  test('validates private fields and calls original mutation only after explicit submit', async () => {
    dialog(); fireEvent.click(screen.getByRole('button', { name: 'Change password' })); await screen.findByText('Please enter the new password'); assert.equal(calls.length, 0)
    fields(); fireEvent.click(screen.getByRole('button', { name: 'Change password' }))
    await waitFor(() => assert.equal(callbacks.close.mock.calls.length, 1)); assert.equal(callbacks.success.mock.calls.length, 1)
    assert.deepEqual(calls, [{ playerId: 'p1', newPassword: 'new-pass', adminPassword: 'operator-pass' }])
  })
  test('refusal retains draft and shows server error instead of claiming success', async () => {
    refused = true; dialog(); fields(); fireEvent.click(screen.getByRole('button', { name: 'Change password' })); await screen.findByText('Password change refused')
    assert.equal(callbacks.close.mock.calls.length, 0); assert.equal(callbacks.success.mock.calls.length, 0)
    assert.equal((screen.getByPlaceholderText('Enter new password') as HTMLInputElement).value, 'new-pass')
  })
})
function workspace(state: PlayerFixtureState & { holdOverview?: boolean; failOverview?: boolean } = {}) {
  let releaseOverview = () => {}
  const link = new ApolloLink((operation) => new Observable((observer) => {
    calls.push({ name: operation.operationName, variables: operation.variables })
    const send = () => {
      try {
        if (state.failOverview && operation.operationName === 'PlayerOverview') throw new Error('Overview temporarily unavailable')
        observer.next(chipsAnswer(operation.operationName, operation.variables, state) ?? walletAnswer(operation.operationName, operation.variables) ?? qtechAnswer(operation.operationName) ?? playerProfileResponse(operation, state)); observer.complete()
      } catch (error) { observer.error(error) }
    }
    queueMicrotask(() => {
      if (state.holdOverview && operation.operationName === 'PlayerOverview') { releaseOverview = send; return }
      send()
    })
  }))
  const view = render(<MockedProvider cache={new InMemoryCache({ typePolicies: { Query: { fields: { agents: { merge: true } } } } })} link={link}><CurrencyProvider><MemoryRouter initialEntries={['/players/profile/p1']}><Routes><Route path="/players/profile/:playerId" element={<PlayerProfilePage />} /><Route path="/players/search" element={<p>Search preview</p>} /></Routes></MemoryRouter></CurrencyProvider></MockedProvider>)
  return { ...view, releaseOverview: () => releaseOverview() }
}
// A phone-width viewport for one test (useBreakpoint reads window.innerWidth when the page mounts).
async function onPhone(run: () => Promise<void>) {
  const width = window.innerWidth
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 })
  try { await run() } finally { Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width }) }
}
/** Opens a tab and finds its first card: by its heading, or by its region name where the card has no title. */
async function tab(label: string, name: string, role: 'heading' | 'region' = 'heading') {
  fireEvent.click(screen.getByRole('tab', { name: label }))
  return screen.findByRole(role, { name })
}
// The period is the kit's period field: its button opens the quick ranges and a calendar, and nothing reaches
// the store until Apply. Its "today" is the IST day: 2026-10-06T18:30Z is midnight starting Wed 7 Oct 2026 there.
const IST_7_OCT = '2026-10-06T18:30:00.000Z'
function at(instant: string) { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(instant)) }
afterEach(() => { vi.useRealTimers(); useModuleAccessStore.getState().setModulesOff([]) })
async function openPeriod() {
  fireEvent.click(screen.getByRole('button', { name: /^Date range:/ }))
  return screen.findByRole('dialog', { name: 'Date range' })
}
async function applyPeriod(stage: (panel: HTMLElement) => void, action = 'Apply') {
  const panel = await openPeriod(); stage(panel)
  fireEvent.click(within(panel).getByRole('button', { name: action }))
  await waitFor(() => assert.ok(screen.queryByRole('dialog', { name: 'Date range' }) === null, 'the period panel closed'))
}
const chip = (name: string) => (panel: HTMLElement) => fireEvent.click(within(within(panel).getByRole('group', { name: 'Quick ranges' })).getByRole('button', { name }))
// What the Overview last asked for: { playerId, dateRange, dateFrom, dateTo }.
const overviewInput = () => (calls.filter((call) => call.name === 'PlayerOverview').at(-1)?.variables as { input: Record<string, unknown> } | undefined)?.input
describe('Player profile workspace', () => {
  test('keeps all existing page branches and role/type-specific tabs without implicit mutations', async () => {
    workspace({ type: 'WHITELABEL_CREDIT' })
    await screen.findByRole('region', { name: 'Player summary' })
    await screen.findByRole('tab', { name: 'Chips' })
    // One Chips tab in place of Credit Management and Credit Statement.
    assert.equal(screen.getAllByRole('tab').length, 13)
    assert.equal(screen.queryByRole('tab', { name: 'Credit Management' }), null); assert.equal(screen.queryByRole('tab', { name: 'Credit Statement' }), null)
    // Transactions, Ledger, Bonuses and Security events have no card title that repeats the tab: a named region.
    for (const [label, name, role] of [['Transactions', 'Transactions', 'region'], ['Ledger', 'Ledger — Cash', 'region'], ['Bonuses', 'Bonuses', 'region'], ['Referral bonus', 'Referral details'], ['VIP status', 'Current VIP tier'], ['Chips', 'Chip statement'], ['Payout account', 'Payout accounts'], ['Activity log', 'Security events', 'region'], ['Responsible gaming', 'Betting limits'], ['Devices & sessions', 'Devices & sessions'], ['Notes & comms', 'Internal notes']] as const) {
      await tab(label, name, role)
      if (role === 'region') assert.equal(screen.queryByRole('heading', { name }), null, `${name} has no repeated card title`)
    }
    assert.equal(calls.some((call) => /^(Set|Change|Add|Adjust|Grant)/.test(String(call.name))), false)
  })
  test('ordinary players omit credit-management and non-whitelabel operators omit payout tab', async () => {
    useAuthStore.setState({ roles: ['Super Admin'] }); workspace()
    await screen.findByRole('region', { name: 'Player summary' })
    assert.equal(screen.queryByRole('tab', { name: 'Chips' }), null); assert.equal(screen.queryByRole('tab', { name: 'Payout account' }), null)
    assert.equal(screen.getAllByRole('tab').length, 11)
    assert.equal(calls.some((call) => call.name === 'ChipAccount'), false)
  })
  test('the head shows who the player is, the actions and every wallet, without an Account summary card', async () => {
    workspace()
    const head = within(await screen.findByRole('region', { name: 'Player summary' }))
    assert.ok(head.getByRole('heading', { name: 'Ananya Rao · long account display name' }))
    for (const text of ['@ananya-preview', 'Active', 'Normal', 'Gold', 'KYC verified', '+91 90000 12345']) assert.ok(head.getByText(text), text)
    // The actions are on the page title's row, beside "Player profile".
    assert.ok(screen.getByRole('button', { name: 'Adjust balance' })); assert.ok(screen.getByRole('button', { name: 'Player actions' }))
    const wallets = within(head.getByRole('group', { name: 'Wallets' }))
    for (const label of ['Balance', 'Exposure', 'Available', 'Bonus wallet', 'Referral bonus']) assert.ok(wallets.getByText(label), label)
    assert.ok(wallets.getByText(/12,345\.67/))
    // Available = Balance − Exposure, the figure the Ledger's Balance After carries.
    const available = wallets.getByText('Available').nextElementSibling?.textContent ?? ''
    assert.ok(/11,495\.67/.test(available), `Available reads ${available}`)
    assert.equal(screen.queryByRole('heading', { name: 'Account summary' }), null)
  })
  test('the Overview groups the period: each product, money flow, bonus and referral, recent bets and transactions', async () => {
    workspace(); await screen.findByRole('heading', { name: 'Performance by product' })
    const products = within(screen.getByRole('table', { name: 'Performance by product' }))
    const sports = within(products.getByRole('row', { name: /^Sports/ }))
    assert.ok(sports.getByText('10')); assert.ok(sports.getByText(/2,500\.00/)); assert.ok(sports.getByText(/850\.00/)); assert.ok(sports.getByText('50%'))
    // Matka has no topProducts row: its settled stake, and no bet count.
    const matka = within(products.getByRole('row', { name: /^Matka/ }))
    assert.equal(matka.getAllByText('—').length, 2); assert.ok(matka.getByText(/1,000\.00/)); assert.ok(matka.getByText('20%'))
    const flow = within(screen.getByRole('region', { name: 'Money flow' }))
    for (const text of ['5 txn', '2 txn', /15,000\.00/, /25,000\.00/]) assert.ok(flow.getByText(text), String(text))
    const bonus = within(screen.getByRole('region', { name: 'Bonus & referral' }))
    assert.ok(bonus.getByText('45%')); assert.ok(bonus.getByText('Referral'))
    const bets = within(screen.getByRole('table', { name: 'Recent bets' }))
    assert.ok(bets.getByText('Sports')); assert.ok(bets.getByText('Won')); assert.ok(bets.getByText(/100\.00/))
    const money = within(screen.getByRole('table', { name: 'Recent transactions' }))
    assert.ok(money.getByText('Deposit')); assert.ok(money.getByText('UPI')); assert.ok(money.getByText(/5,000\.00/)); assert.ok(money.getByText('Withdrawal'))
    const details = within(screen.getByRole('complementary', { name: 'Player details' }))
    for (const text of ['Gold', 'Verified · level 2', 'Low', 'INR', 'Sports', 'Casino', 'Matka', 'Login']) assert.ok(details.getAllByText(text).length, text)
    // Nothing on the Overview reads another tab's data.
    assert.equal(calls.some(call => ['PlayerTransactions', 'PlayerBets', 'PlayerBonuses', 'PlayerVip', 'PlayerNotes', 'PlayerDevices'].includes(String(call.name))), false)
  })
  test('after Adjust Balance from the head, the Overview money flow is read again with the head', async () => {
    workspace(); await screen.findByRole('heading', { name: 'Performance by product' })
    const reads = (name: string) => calls.filter((call) => call.name === name).length
    const profileReads = reads('PlayerProfile'), overviewReads = reads('PlayerOverview')
    fireEvent.click(screen.getByRole('button', { name: 'Adjust balance' }))
    const d = await screen.findByRole('dialog', { name: 'Adjust balance' })
    fireEvent.change(within(d).getByRole('textbox', { name: 'Deposit amount' }), { target: { value: '30' } })
    fireEvent.change(within(d).getByRole('textbox', { name: 'Reason' }), { target: { value: 'Manual correction' } })
    await act(async () => { fireEvent.click(within(d).getByRole('button', { name: 'Deposit' })) })
    await waitFor(() => assert.equal(reads('PlayerOverview'), overviewReads + 1, 'the Overview is read again'))
    assert.equal(reads('PlayerProfile'), profileReads + 1)
    assert.deepEqual(calls.find((call) => call.name === 'AdjustWallet')?.variables, { userId: 'p1', amount: 30, applyBonus: false, reason: 'Manual correction' })
  })
  test('the Overview links open their tabs, and Bets History keeps the period control', async () => {
    workspace(); await screen.findByRole('heading', { name: 'Performance by product' })
    fireEvent.click(within(screen.getByRole('region', { name: 'Recent bets' })).getByRole('button', { name: 'All bets' }))
    assert.equal(screen.getByRole('tab', { name: 'Bets history' }).getAttribute('aria-selected'), 'true')
    assert.ok(screen.getByRole('button', { name: /^Date range:/ }))
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }))
    fireEvent.click(await screen.findByRole('button', { name: 'VIP status' }))
    assert.equal(screen.getByRole('tab', { name: 'VIP status' }).getAttribute('aria-selected'), 'true')
  })
  test('on a phone the product table keeps product, stake and P/L, with the bet count under each product', () => onPhone(async () => {
    workspace(); await screen.findByRole('heading', { name: 'Performance by product' })
    const table = within(screen.getByRole('table', { name: 'Performance by product' }))
    for (const name of ['Bets', 'Open stake', 'GGR', 'Share of stake']) assert.equal(table.queryByRole('columnheader', { name }), null, name)
    for (const name of ['Product', 'Stake', 'Player P/L']) assert.ok(table.getByRole('columnheader', { name }), name)
    assert.ok(table.getByText('10 bets')); assert.ok(table.getByText('16 bets'))
  }))
  test('the QTech tab needs casino.bets:view, keeps the period control and reads QT for this player', async () => {
    const without = workspace(); await screen.findByRole('heading', { name: 'Performance by product' })
    assert.equal(screen.queryByRole('tab', { name: 'QTech' }), null, 'hidden without casino.bets:view')
    without.unmount()
    useAuthStore.setState({ permissions: [...useAuthStore.getState().permissions, { domain: 'casino.bets', actions: ['view'] }] })
    workspace(); fireEvent.click(await screen.findByRole('tab', { name: 'QTech' }))
    await screen.findByRole('heading', { name: 'QTech records' })
    assert.ok(screen.getByRole('button', { name: /^Date range:/ }), 'QTech reads the period Bets and Transactions read')
    const table = await screen.findByRole('table', { name: 'QTech game rounds' })
    await within(table).findByText('qt-round-1')
    const asked = calls.find((call) => call.name === 'QtechGameRounds')?.variables as Record<string, unknown>
    assert.equal(asked.playerId, 'p1'); assert.equal(asked.pageSize, 20); assert.equal(asked.cursor, null)
    assert.equal(calls.some((call) => call.name === 'QtechRoundDetail' || call.name === 'QtechPlayerServiceUrl'), false, 'nothing else is asked of QT unasked')
  })
  test('a persisted unavailable tab renders the advertised Overview fallback', async () => {
    workspace(); await screen.findByRole('region', { name: 'Player summary' })
    await act(async () => { usePlayerProfileStore.getState().setActiveTab('p1', 'credit-management') })
    assert.equal(screen.getByRole('tab', { name: 'Overview' }).getAttribute('aria-selected'), 'true')
    await screen.findByRole('heading', { name: 'Performance by product' })
  })
  test('financial wallet and bonus KPIs stay masked when view permissions are absent', async () => {
    useAuthStore.setState({ permissions: [{ domain: 'players.profile', actions: ['view'] }] }); workspace()
    await screen.findByRole('heading', { name: 'Performance by product' })
    assert.ok(screen.getAllByText('••••').length >= 4)
    const group = within(screen.getByRole('group', { name: 'Wallet type' })); fireEvent.click(group.getByRole('button', { name: 'Bonus' }))
    assert.ok(screen.getAllByText('••••').length >= 4)
  })
  test('the period is one field: no preset rail and no From / To date inputs beside it', async () => {
    at(IST_7_OCT); workspace(); await screen.findByRole('heading', { name: 'Performance by product' })
    assert.ok(screen.getByRole('button', { name: 'Date range: 07 Oct 2026 – 07 Oct 2026, Today' }))
    assert.ok(screen.queryByRole('group', { name: 'Date range' }) === null, 'no segmented presets')
    assert.ok(screen.queryByLabelText('From') === null && screen.queryByLabelText('To') === null, 'no date inputs')
    const panel = await openPeriod()
    assert.deepEqual(within(within(panel).getByRole('group', { name: 'Quick ranges' })).getAllByRole('button').map((button) => button.textContent), ['All time', 'Today', 'Yesterday', 'Last week', 'Last month'])
    assert.deepEqual(overviewInput(), { playerId: 'p1', dateRange: 'today', dateFrom: null, dateTo: null })
  })
  test('quick ranges keep the PlayerOverview input contract: the store\'s presets by name, the others as their IST days', async () => {
    at(IST_7_OCT); workspace(); await screen.findByRole('heading', { name: 'Performance by product' })
    await applyPeriod(chip('Yesterday'))
    await waitFor(() => assert.deepEqual(overviewInput(), { playerId: 'p1', dateRange: 'yesterday', dateFrom: null, dateTo: null }))
    // "No date filter" is `all` to the field and `all_time` to the store and the API.
    await applyPeriod(chip('All time'))
    await waitFor(() => assert.deepEqual(overviewInput(), { playerId: 'p1', dateRange: 'all_time', dateFrom: null, dateTo: null }))
    assert.ok(screen.getByRole('button', { name: 'Date range: All time' }))
    // Wed 7 Oct is in the week of Mon 5 Oct: last week is Mon 28 Sep to Sun 4 Oct, last month is September.
    await applyPeriod(chip('Last week'))
    await waitFor(() => assert.deepEqual(overviewInput(), { playerId: 'p1', dateRange: '', dateFrom: '2026-09-28', dateTo: '2026-10-04' }))
    assert.ok(screen.getByRole('button', { name: 'Date range: 28 Sep 2026 – 04 Oct 2026, Last week' }))
    await applyPeriod(chip('Last month'))
    await waitFor(() => assert.deepEqual(overviewInput(), { playerId: 'p1', dateRange: '', dateFrom: '2026-09-01', dateTo: '2026-09-30' }))
    assert.equal(calls.some((call) => call.name === 'PlayerOverview' && ['7d', '30d'].includes(String((call.variables as { input: { dateRange: string } }).input.dateRange))), false, 'the rolling 7d / 30d presets are no longer sent')
  })
  test('a range picked on the calendar reaches PlayerOverview as its two days, on Apply only; Reset returns to Today', async () => {
    at(IST_7_OCT); workspace(); await screen.findByRole('heading', { name: 'Performance by product' })
    const reads = () => calls.filter((call) => call.name === 'PlayerOverview').length
    const before = reads()
    const panel = await openPeriod()
    pickCalendarRange(panel, '2026-09-01', '2026-09-18')
    assert.equal(reads(), before, 'nothing is read until Apply')
    fireEvent.click(within(panel).getByRole('button', { name: 'Apply' }))
    await waitFor(() => assert.deepEqual(overviewInput(), { playerId: 'p1', dateRange: '', dateFrom: '2026-09-01', dateTo: '2026-09-18' }))
    assert.ok(await screen.findByRole('button', { name: 'Date range: 01 Sep 2026 – 18 Sep 2026, Custom' }))
    // Bets History reads the same period, stated by the same field.
    fireEvent.click(screen.getByRole('tab', { name: 'Bets history' }))
    assert.ok(screen.getByRole('button', { name: 'Date range: 01 Sep 2026 – 18 Sep 2026, Custom' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }))
    await applyPeriod(() => {}, 'Reset')
    await waitFor(() => assert.deepEqual(overviewInput(), { playerId: 'p1', dateRange: 'today', dateFrom: null, dateTo: null }))
    assert.ok(screen.getByRole('button', { name: 'Date range: 07 Oct 2026 – 07 Oct 2026, Today' }))
  })
  test('notes validate before submit, preserve exact payload and refresh only on confirmed success', async () => {
    workspace(); await screen.findByRole('region', { name: 'Player summary' }); await tab('Notes & comms', 'Internal notes')
    fireEvent.click(screen.getByRole('button', { name: 'Add note' })); const modal = within(screen.getByRole('dialog', { name: 'Add note' }))
    fireEvent.click(modal.getByRole('button', { name: 'OK' })); await modal.findByText('Please enter content')
    assert.equal(calls.filter((call) => call.name === 'AddPlayerNote').length, 0)
    fireEvent.change(modal.getByLabelText(/^Content/), { target: { value: '  account reviewed  ' } }); fireEvent.change(modal.getByLabelText('Tags'), { target: { value: 'risk, risk, ,vip' } }); fireEvent.click(modal.getByLabelText('Pin this note')); fireEvent.click(modal.getByRole('button', { name: 'OK' }))
    await waitFor(() => assert.equal(Boolean(screen.queryByRole('dialog', { name: 'Add note' })), false))
    assert.deepEqual(calls.find((call) => call.name === 'AddPlayerNote')?.variables, { input: { playerId: 'p1', content: '  account reviewed  ', category: null, tags: ['risk', 'risk', 'vip'], isPinned: true } })
  })
  test('refused note keeps its draft and dialog open', async () => {
    workspace({ refused: true }); await screen.findByRole('region', { name: 'Player summary' }); await tab('Notes & comms', 'Internal notes'); fireEvent.click(screen.getByRole('button', { name: 'Add note' }))
    const modal = within(screen.getByRole('dialog', { name: 'Add note' })); fireEvent.change(modal.getByLabelText(/^Content/), { target: { value: 'keep draft' } }); fireEvent.click(modal.getByRole('button', { name: 'OK' })); await modal.findByText('Note refused')
    assert.equal((modal.getByLabelText(/^Content/) as HTMLTextAreaElement).value, 'keep draft')
  })
  test('a whitelabel credit player shows its chips in the head (no credit reference), and its admin parent gets D / W', async () => {
    useAuthStore.setState({ permissions: [...useAuthStore.getState().permissions, { domain: 'agents.credit', actions: ['update'] }] })
    workspace({ type: 'WHITELABEL_CREDIT' })
    const head = within(await screen.findByRole('region', { name: 'Player summary' }))
    const chips = within(head.getByRole('group', { name: 'Chips' }))
    for (const label of ['Balance', 'Exposure', 'Available']) assert.ok(chips.getByText(label), label)
    for (const text of [/12,345\.67/, /850\.00/, /11,495\.67/]) assert.ok(await chips.findByText(text), String(text))
    for (const text of ['Credit Limit', 'Credit Used', 'Credit Reference', 'Ref P/L']) assert.equal(chips.queryByText(text), null, text)
    assert.deepEqual(calls.find((call) => call.name === 'ChipAccount')?.variables, { accountType: 'PLAYER', accountId: 'p1' })
    // The old Adjust Credit is gone; the admin is a whitelabel credit player's direct parent.
    assert.equal(screen.queryByRole('button', { name: 'Adjust Credit' }), null)
    const actions = within(await screen.findByRole('group', { name: 'Chips for ananya-preview' }))
    fireEvent.click(actions.getByRole('button', { name: 'Deposit chips to ananya-preview' }))
    assert.ok(await screen.findByRole('dialog'))
    assert.equal(calls.some((call) => call.name === 'DepositChips'), false)
  })
  test('the Chips tab shows the figures and the chip statement', async () => {
    workspace({ type: 'WHITELABEL_CREDIT' }); await screen.findByRole('region', { name: 'Player summary' })
    await tab('Chips', 'Chip statement')
    const figures = within(await screen.findByRole('group', { name: 'Player chip figures' }))
    // A player's three figures: Balance, Exposure, Available (owner 2026-12-13: no credit reference or P/L figure).
    for (const text of [/12,345\.67/, /850\.00/, /11,495\.67/]) assert.ok(await figures.findByText(text), String(text))
    assert.equal(figures.queryByText(/Credit Reference|Ref P\/L|Unsettled P\/L/), null)
    const statement = await screen.findByRole('table', { name: 'Player chip statement' })
    await within(statement).findByText('Preview top-up')
    assert.deepEqual(calls.find((call) => call.name === 'ChipStatement')?.variables, { accountType: 'PLAYER', accountId: 'p1', from: null, to: null, offset: 0, limit: 20 })
    assert.equal(calls.some((call) => ['PlayerCreditStatement', 'PlayerCreditAdjustments', 'PlayerCreditTransactions'].includes(String(call.name))), false)
  })
  test('the points at a tier change and a pinned note are grey label badges', async () => {
    workspace(); await screen.findByRole('region', { name: 'Player summary' })
    await tab('VIP status', 'Current VIP tier')
    assert.ok((await screen.findByText('2,500 pts')).classList.contains(badge.label))
    await tab('Notes & comms', 'Internal notes')
    assert.ok((await screen.findByText('Pinned')).classList.contains(badge.label))
  })
  test('no-handler responsible-gaming, session and VIP controls are explicit read-only', async () => {
    workspace(); await screen.findByRole('region', { name: 'Player summary' })
    await tab('Responsible gaming', 'Betting limits'); assert.ok((screen.getByRole('button', { name: 'Update limits' }) as HTMLButtonElement).disabled)
    // Devices and sessions are not tracked: the tab says so, offers no Terminate controls and reads nothing.
    await tab('Devices & sessions', 'Devices & sessions'); assert.ok(screen.getByText('Not tracked yet'))
    assert.equal(screen.queryByRole('button', { name: 'Terminate All' }), null)
    assert.equal(calls.some((call) => ['PlayerDevices', 'PlayerSessions'].includes(String(call.name))), false)
    await tab('VIP status', 'Current VIP tier'); assert.ok((screen.getByRole('button', { name: 'Adjust tier' }) as HTMLButtonElement).disabled)
    await tab('Bonuses', 'Bonuses', 'region'); assert.equal(screen.queryByRole('button', { name: 'Grant bonus' }), null)
  })
  test("a roll-over bonus card's campaign details name its wagering wallet; Main Wallet has no release type", async () => {
    const details = async () => {
      await screen.findByRole('region', { name: 'Player summary' }); await tab('Bonuses', 'Bonuses', 'region')
      fireEvent.click(await screen.findByRole('button', { name: 'Details' }))
      return screen.findByText('Wagering wallet')
    }
    // A campaign saved before the wallet existed reads as Bonus Wallet and keeps its release type.
    const view = workspace()
    assert.equal((await details()).nextElementSibling?.textContent, 'Bonus wallet')
    assert.ok(screen.getByText('Release type'))
    view.unmount()

    workspace({ wageringWallet: 'main' })
    assert.equal((await details()).nextElementSibling?.textContent, 'Main wallet')
    assert.ok(screen.queryByText('Release type') === null, 'no release type for the main wallet')
  })
  test("the card's own wagering wallet wins over its campaign's (the campaign can change after the card was made)", async () => {
    const details = async () => {
      await screen.findByRole('region', { name: 'Player summary' }); await tab('Bonuses', 'Bonuses', 'region')
      fireEvent.click(await screen.findByRole('button', { name: 'Details' }))
      return screen.findByText('Wagering wallet')
    }
    const view = workspace({ wageringWallet: 'main', cardWageringWallet: 'bonus' })
    assert.equal((await details()).nextElementSibling?.textContent, 'Bonus wallet')
    assert.ok(screen.getByText('Release type'), 'a bonus-wallet card keeps its release type')
    view.unmount()

    workspace({ wageringWallet: 'bonus', cardWageringWallet: 'main' })
    assert.equal((await details()).nextElementSibling?.textContent, 'Main wallet')
    assert.ok(screen.queryByText('Release type') === null, 'no release type for a main-wallet card')
  })
  test('profile failure and denied access show the original recovery navigation', async () => {
    workspace({ missing: true }); await screen.findByText('Player not found'); assert.ok(screen.getByRole('button', { name: 'Retry' }))
  })
  test("a Super Admin in core mode is told how to open a whitelabel's player instead of a bare not found", async () => {
    const directorMode = useUIStore.getState().directorMode
    try {
      useAuthStore.setState({ roles: ['Super Admin'] }); useUIStore.setState({ directorMode: 'core' })
      workspace({ missing: true }); await screen.findByText(/switch to whitelabel mode in the top bar/)
      assert.ok(screen.getByText('Select a whitelabel')); assert.equal(screen.queryByText('Player not found'), null)
    } finally { useUIStore.setState({ directorMode }) }
  })
  test('credit players get the Chips tab with players.credit:view; without it no chips are read and the head is masked', async () => {
    const first = workspace({ type: 'AGENT_CREDIT' })
    await screen.findByRole('region', { name: 'Player summary' })
    await tab('Chips', 'Chip statement')
    assert.ok(calls.some((call) => call.name === 'ChipStatement'))
    // An agent credit player belongs to its agent: an admin gets no D / W for it.
    assert.equal(screen.queryByRole('button', { name: 'Deposit chips to ananya-preview' }), null)
    first.unmount(); calls = []
    useAuthStore.setState({ permissions: [{ domain: 'players.profile', actions: ['view'] }] })
    workspace({ type: 'AGENT_CREDIT' })
    const head = within(await screen.findByRole('region', { name: 'Player summary' }))
    assert.equal(screen.queryByRole('tab', { name: 'Chips' }), null)
    assert.equal(within(head.getByRole('group', { name: 'Chips' })).getAllByText('••••').length, 3, 'Balance, Exposure and Available are masked')
    assert.equal(calls.some((call) => call.name === 'ChipAccount'), false)
  })
  test('main view guard remains required for an admin without profile:view', async () => {
    useAuthStore.setState({ permissions: [] }); workspace(); await screen.findByText("You don't have permission to view player profiles. Please contact your administrator.")
    assert.equal(screen.queryByRole('region', { name: 'Player summary' }), null)
    assert.equal(calls.some(call => call.name === 'PlayerProfile' || call.name === 'PlayerOverview'), false)
  })
  test('a delayed Overview leaves the header and other tabs usable without preloading inactive tabs', async () => {
    const view = workspace({ holdOverview: true })
    await screen.findByRole('region', { name: 'Player summary' })
    assert.equal(calls.some(call => ['PlayerTransactions', 'PlayerBets', 'PlayerBonuses', 'PlayerVip'].includes(String(call.name))), false)
    await tab('Transactions', 'Transactions', 'region')
    await waitFor(() => assert.ok(calls.some(call => call.name === 'PlayerTransactions')))
    assert.equal(calls.filter(call => call.name === 'PlayerOverview').length, 1)
    await tab('Bonuses', 'Bonuses', 'region')
    await waitFor(() => assert.ok(calls.some(call => call.name === 'PlayerBonuses')))
    assert.equal(calls.some(call => call.name === 'PlayerVip'), false)
    await act(async () => view.releaseOverview())
    await tab('Overview', 'Performance by product')
    assert.equal(calls.filter(call => call.name === 'PlayerProfile').length, 1)
  })
  test('an Overview failure does not block tabs and Retry requests fresh stats', async () => {
    const state = { failOverview: true }
    workspace(state); await screen.findByText('Failed to load stats.')
    // The failure sits in the Overview; every other tab stays usable.
    await tab('Transactions', 'Transactions', 'region')
    state.failOverview = false
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
    await waitFor(() => assert.equal(Boolean(screen.queryByText('Failed to load stats.')), false))
    assert.equal(calls.filter(call => call.name === 'PlayerOverview').length, 2)
    await screen.findByRole('heading', { name: 'Performance by product' })
  })
})
// A whitelabel's switched-off modules (owner 2026-12-10): its staff see no tab, wallet, fact, row or pill of them.
describe('Player profile with modules switched off', () => {
  test('casino, bonuses, referrals and agents off: no QTech, Bonuses, Referral Bonus or Chips tab, no bonus or referral wallet, no agent facts', async () => {
    useModuleAccessStore.getState().setModulesOff(['casino', 'bonuses', 'referrals', 'agents'])
    useAuthStore.setState({ permissions: [...useAuthStore.getState().permissions, { domain: 'casino.bets', actions: ['view'] }] })
    workspace({ type: 'COMMISSION_AGENT_PLAYER' })
    const head = within(await screen.findByRole('region', { name: 'Player summary' }))
    const tabs = screen.getAllByRole('tab').map((tab) => tab.textContent ?? '')
    for (const name of ['QTech', 'Bonuses', 'Referral bonus', 'Chips']) assert.ok(!tabs.includes(name), `no ${name} tab: ${tabs.join(',')}`)
    const wallets = within(head.getByRole('group', { name: 'Wallets' }))
    assert.ok(wallets.getByText('Balance')); assert.ok(wallets.getByText('Exposure'))
    for (const label of ['Bonus wallet', 'Referral bonus']) assert.ok(wallets.queryByText(label) === null, `no ${label}`)
    for (const label of ['Referred by', 'Agent']) assert.ok(head.queryByText(label) === null, `no ${label} fact`)
    assert.ok(head.queryByText('Commission agent player') === null, 'no agent player type')

    await screen.findByRole('heading', { name: 'Performance by product' })
    const products = within(screen.getByRole('table', { name: 'Performance by product' }))
    assert.ok(products.getByRole('row', { name: /^Sports/ }))
    assert.ok(products.queryByRole('row', { name: /^Casino/ }) === null, 'no casino product row')
    assert.ok(screen.queryByRole('region', { name: 'Bonus & referral' }) === null, 'no bonus and referral card')
    assert.ok(screen.queryByRole('group', { name: 'Wallet type' }) === null, 'no wallet switch with only cash left')
    const details = within(screen.getByRole('complementary', { name: 'Player details' }))
    assert.ok(details.queryByText('Casino') === null, 'no casino access pill')
    assert.ok(details.queryByText(/^Casino /) === null, 'no casino max bet')
    assert.ok(details.queryByText('Bonus') === null, 'no bonus eligibility pill')
    assert.ok(details.queryByText('Player type') === null, 'no player type with agents off')
  })

  test('bonuses off, referrals on: the Overview keeps the referral half and the head the referral wallet', async () => {
    useModuleAccessStore.getState().setModulesOff(['bonuses'])
    workspace()
    const head = within(await screen.findByRole('region', { name: 'Player summary' }))
    const wallets = within(head.getByRole('group', { name: 'Wallets' }))
    assert.ok(wallets.getByText('Referral bonus'))
    assert.ok(wallets.queryByText('Bonus wallet') === null, 'no bonus wallet')
    await screen.findByRole('heading', { name: 'Performance by product' })
    const card = within(screen.getByRole('region', { name: 'Referral' }))
    assert.ok(card.queryByText('Wagering') === null, 'no bonus half')
    const switcher = within(screen.getByRole('group', { name: 'Wallet type' }))
    assert.ok(switcher.queryByRole('button', { name: 'Bonus' }) === null, 'no Bonus wallet tab')
    assert.ok(switcher.getByRole('button', { name: 'Referral bonus' }))
  })
})
