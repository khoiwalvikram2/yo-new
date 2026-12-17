/**
 * The details drawer against stubbed replies: a queue opens with its rows oldest first and a footer that names the
 * queue, a player row inside opens the player drawer and Back returns, a quiet today shows yesterday's figure by now
 * and no chart, and a viewer without money rights sees no amounts.
 */
import { afterEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ApolloClient, ApolloLink, ApolloProvider, InMemoryCache, Observable } from '@apollo/client'
import dayjs from 'dayjs'
import type { OverviewData, Operations, Part } from '../useOverviewData'
import type { OverviewGates } from '../overviewGates'
import type { Pace, PacePoint } from '../paceModel'
import type { DetailKey } from './detailKeys'
import { DetailDrawer } from './DetailDrawer'
import { detailIcon } from './detailHead'

vi.mock('@/shared/core/CurrencyContext', () => ({
  useCurrency: () => ({
    convertFromWhitelabelCurrency: (amount: number) => amount,
    getCurrencySymbol: () => '₹',
    selectedCurrency: 'INR',
    formatAmount: (amount: number, code?: string) => `${code ?? 'INR'} ${amount}`,
  }),
}))

afterEach(cleanup)

const part = <T,>(data: T | undefined): Part<T> => ({ data, loading: false, error: undefined })
const start = dayjs().tz('Asia/Kolkata').startOf('day')
const dateRange = { dateFrom: start.toISOString(), dateTo: start.endOf('day').toISOString() }

const ZERO: Omit<PacePoint, 'at'> = {
  turnover: 0, ggr: 0, ngr: 0, deposits: 0, withdrawals: 0, sportsGGR: 0, casinoGGR: 0, matkaGGR: 0,
  depositCount: 0, withdrawalCount: 0, firstDeposits: 0, newPlayers: 0, bets: 0, activePlayers: 0, returningPlayers: 0,
}
const point = (hour: number, over: Partial<PacePoint> = {}): PacePoint => ({ ...ZERO, at: start.add(hour, 'hour').toISOString(), ...over })

/** Today with nothing settled yet; yesterday had NGR by now. */
const QUIET: Pace = {
  bucket: 'HOUR',
  money: true,
  leftOut: [],
  current: { from: dateRange.dateFrom, to: dateRange.dateTo, points: Array.from({ length: 19 }, (_, i) => point(i)), totals: point(0), products: [] },
  previous: {
    from: start.subtract(1, 'day').toISOString(),
    to: start.toISOString(),
    points: Array.from({ length: 24 }, (_, i) => point(i - 24, { ngr: 1000, ggr: 1200, turnover: 20000 })),
    totals: point(-24, { ngr: 24000, ggr: 28800, turnover: 480000 }),
    products: [],
  },
  previousSameTime: point(-24, { ngr: 41350, ggr: 45000, turnover: 400000 }),
}

const OPS = (money: boolean): Operations => ({
  pendingDepositRequests: 0, pendingDepositAmount: money ? 0 : null,
  pendingWithdrawalRequests: 2, pendingWithdrawalAmount: money ? 13000 : null,
  pendingPayoutAccounts: 0, oldestPendingWithdrawalAt: dayjs().subtract(134, 'minute').toISOString(), oldestPendingDepositAt: null,
  onlineNow: 3, staleSportsBets: 0, staleSportsEvents: 0, staleSportsHours: 24, stuckCasinoRounds: 0, casinoStuckMinutes: 30,
  overdueMatkaBets: 0, overdueMatkaMarkets: 0, money, leftOut: null,
})

const DATA = (money: boolean): OverviewData => ({
  pace: part(QUIET), ops: part(OPS(money)), realtime: part<never>(undefined), insights: part<never>(undefined), exposure: part<never>(undefined),
  agents: part<never>(undefined), whitelabels: part<never>(undefined), leftOut: [],
})

const GATES = (money: boolean): OverviewGates => ({
  revenue: money, cash: money, products: money, bets: money, risk: money, players: true, agents: false, whitelabels: false,
  chips: { wd: true, dep: true, pa: true, sp: false, ca: false, mt: false },
})

const COLUMN = (key: string, kind: string) => ({ __typename: 'DashboardDrillColumn', key, label: key, kind })
/** The pending withdrawals, newest first, so the drawer's own oldest-first order shows. */
const PENDING = {
  __typename: 'DashboardDrilldown', kind: 'pending_withdrawals', title: 'Pending withdrawal requests', subtitle: 'Waiting now',
  columns: [COLUMN('username', 'player'), COLUMN('player_name', 'text'), COLUMN('phone', 'text'), COLUMN('agent', 'agent'),
    COLUMN('amount', 'money'), COLUMN('account', 'text'), COLUMN('balance', 'money'), COLUMN('requested', 'datetime'), COLUMN('waiting', 'duration')],
  rows: [
    { id: 'w2', cells: ['demo_player_012', null, null, null, '3000', 'UPI · demo012@okaxis', '9000', dayjs().subtract(41, 'minute').toISOString(), '41'], playerId: 12 },
    { id: 'w1', cells: ['demo_player_192', null, null, null, '10000', 'BANK · HDFC · ••4821', '20000', dayjs().subtract(134, 'minute').toISOString(), '134'], playerId: 192 },
  ].map((r) => ({ __typename: 'DashboardDrillRow', agentId: null, currency: null, ...r })),
  total: 2,
  page: '/payments/withdrawal-requests',
}
const PROFILE = {
  __typename: 'PlayerProfile', id: '192', username: 'demo_player_192', status: 'ACTIVE', createdAt: '2026-12-02T06:00:00.000Z',
  lastLogin: null, kycStatus: 'VERIFIED', vipTierName: 'Gold', wallet: { __typename: 'Wallet', currency: 'INR', balance: 12400 },
}

function mount(openKey: DetailKey, money = true) {
  const link = new ApolloLink((operation) => new Observable((observer) => {
    const name = operation.operationName
    const data =
      name === 'DashboardDrilldown' ? { dashboardDrilldown: PENDING }
      : name === 'DashboardPlayer' ? { playerProfile: PROFILE }
      : name === 'DashboardPlayerPeriod' ? { playerOverview: { __typename: 'PlayerOverview', kpis: { __typename: 'PlayerKPIs', profitLoss: -3200, settledBetsCount: 6, openBetsCount: 1 } } }
      : { playerBets: { __typename: 'PlayerBetsPage', items: [] } }
    const timer = setTimeout(() => { observer.next({ data }); observer.complete() }, 1)
    return () => clearTimeout(timer)
  }))
  const onClose = vi.fn()
  render(
    <MemoryRouter>
      <ApolloProvider client={new ApolloClient({ link, cache: new InMemoryCache() })}>
        <DetailDrawer openKey={openKey} onClose={onClose} data={DATA(money)} gates={GATES(money)} dateRange={dateRange} bucket="HOUR" preset="today" />
      </ApolloProvider>
    </MemoryRouter>,
  )
  return { onClose }
}

const title = () => screen.getByRole('heading', { level: 2 }).textContent

describe('DetailDrawer', () => {
  test('a queue lists its rows oldest first, and its button opens the queue', async () => {
    mount('queue:wd')
    assert.equal(title(), 'Withdrawals waiting')
    const list = await screen.findByRole('list', { name: 'Withdrawals waiting' })
    const rows = within(list).getAllByRole('button').map((b) => b.textContent ?? '')
    assert.equal(rows.length, 2)
    assert.match(rows[0], /demo_player_192.*₹10,000.*Bank · HDFC · ••4821.*2 h 14 min/)
    assert.match(rows[1], /demo_player_012.*₹3,000/)
    assert.ok(screen.getByText('₹13,000'))
    assert.ok(screen.getByText('Yellow means it has waited longer than usual.'))
    const go = screen.getByRole('link', { name: 'Open withdrawals' })
    assert.equal(go.getAttribute('href'), '/payments/withdrawal-requests')
  })

  test('a player row opens the player drawer, and Back returns to the queue', async () => {
    mount('queue:wd')
    const list = await screen.findByRole('list', { name: 'Withdrawals waiting' })
    fireEvent.click(within(list).getByRole('button', { name: /demo_player_192/ }))
    await waitFor(() => assert.equal(title(), 'demo_player_192'))
    assert.ok(await screen.findByText('Gold'))
    assert.ok(screen.getByText('₹12,400'))
    assert.equal(screen.getByRole('link', { name: 'Open player' }).getAttribute('href'), '/players/profile/192')
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    assert.equal(title(), 'Withdrawals waiting')
    assert.ok(!screen.queryByRole('button', { name: 'Back' }))
  })

  test('a quiet today shows yesterday by now, grey zero and no chart', () => {
    mount('metric:ngr')
    assert.equal(title(), 'Net revenue (NGR)')
    assert.match(screen.getByText(/^Yesterday by \d\d:\d\d: ₹41,350$/).textContent ?? '', /41,350/)
    assert.ok(screen.getByText('₹0'))
    assert.ok(screen.getByText('Nothing settled yet today'))
    assert.ok(!screen.queryByRole('group', { name: /running total/ }))
    assert.doesNotMatch(screen.getByRole('dialog').textContent ?? '', /%/)
    assert.ok(screen.getByRole('link', { name: 'Open P&L report' }))
  })

  test('a viewer without money rights sees counts and no amounts', async () => {
    mount('queue:wd', false)
    const list = await screen.findByRole('list', { name: 'Withdrawals waiting' })
    assert.equal(within(list).getAllByRole('button').length, 2)
    assert.ok(screen.getByText('Waiting'))
    assert.doesNotMatch(screen.getByRole('dialog').textContent ?? '', /₹|Amount/)
  })

  test('closing clears the stack and tells the page', async () => {
    const { onClose } = mount('queue:wd')
    fireEvent.click(within(await screen.findByRole('list', { name: 'Withdrawals waiting' })).getByRole('button', { name: /demo_player_012/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }))
    assert.equal(onClose.mock.calls.length, 1)
  })

  test('the head carries a decorative icon of what was opened', () => {
    mount('queue:wd')
    assert.ok(screen.getByRole('dialog').querySelector('svg[aria-hidden="true"][fill="currentColor"]'))
    assert.deepEqual(
      (['queue:sp', 'metric:hold', 'cash:net', 'cash:wd', 'event:sports:1', 'player:7', 'wl:x'] as DetailKey[]).map(detailIcon),
      ['sp', 'hold', 'cash', 'wd', 'risk', 'user', 'wls'],
    )
  })
})
