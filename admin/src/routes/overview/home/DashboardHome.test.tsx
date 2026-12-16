/**
 * The new Overview against stubbed replies, as each kind of viewer sees it: a busy whitelabel admin (every block, NGR
 * from the pace totals, "vs yesterday by 18:34"), a quiet day (no percent of nothing, "All clear", the ghost note), a
 * support role (no money asked or shown), finance (no players or risk), a Super Admin in "All whitelabels" (the
 * whitelabels and who is left out) and switched-off modules. Clicks only call the drawer's opener here.
 */
import { afterEach, beforeEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ApolloClient, ApolloLink, ApolloProvider, InMemoryCache, Observable } from '@apollo/client'
import type { FieldNode, OperationDefinitionNode, SelectionSetNode } from 'graphql'
import { useAuthStore } from '@/shared/core/authStore'
import { useModuleAccessStore } from '@/shared/core/moduleAccessStore'
import { useDashboardStore } from '@/state/dashboardStore'
import { DashboardHome } from './DashboardHome'

vi.mock('@/shared/core/CurrencyContext', () => ({
  useCurrency: () => ({
    convertFromWhitelabelCurrency: (amount: number) => amount,
    getCurrencySymbol: () => '₹',
    selectedCurrency: 'INR',
    formatAmount: (amount: number) => `₹${amount}`,
  }),
}))

/* The IST clock held at 18:34 on 16 Dec 2026. */
const { NOW } = vi.hoisted(() => ({ NOW: Date.parse('2026-12-16T13:04:00.000Z') }))
vi.mock('@/shared/utils/date', async (importOriginal) => {
  const mod = await importOriginal<typeof import('@/shared/utils/date')>()
  const { default: dj } = await import('dayjs')
  return { ...mod, nowIST: () => dj(NOW).tz(mod.DEFAULT_ADMIN_TZ) }
})

/* The drawer is built elsewhere: here it only says what it was asked to open. */
vi.mock('./detail/DetailDrawer', () => ({
  DetailDrawer: ({ openKey }: { openKey: string | null }) => (openKey ? <output data-testid="drawer">{openKey}</output> : null),
}))

const perm = (domain: string, ...actions: string[]) => ({ domain, actions })
const ALL = [perm('all', '*')]
const SUPPORT = [perm('overview.dashboard', 'view'), perm('players.list', 'view'), perm('payments.deposits', 'view'), perm('payments.withdrawals', 'view')]
const FINANCE = [perm('overview.dashboard', 'view'), perm('finance', 'read'), perm('reporting.pnl', 'view'), perm('payments.deposits', 'view'), perm('payments.withdrawals', 'view')]

const ago = (mins: number) => new Date(NOW - mins * 60_000).toISOString()
const times = <T,>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i))

function pace(quiet: boolean, money = true) {
  const m = (v: number) => (money ? v : null)
  const slot = { ngr: m(2000), ggr: m(2200), turnover: m(25000), deposits: m(9000), withdrawals: m(6000), activePlayers: 10, bets: 30 }
  const zero = { ngr: m(0), ggr: m(0), turnover: m(0), deposits: m(0), withdrawals: m(0) }
  return {
    bucket: 'HOUR',
    money,
    leftOut: [],
    current: {
      from: '2026-12-15T18:30:00.000Z',
      to: '2026-12-16T18:30:00.000Z',
      points: times(19, () => (quiet ? zero : slot)),
      totals: quiet ? zero : { ngr: m(38000), ggr: m(41800), turnover: m(475000), deposits: m(171000), withdrawals: m(114000), activePlayers: 214, newPlayers: 9, firstDeposits: 4, returningPlayers: 171, bets: 570 },
      products: quiet ? [] : [
        { product: 'sports', turnover: m(300000), ggr: m(28900), bets: 300, players: 142 },
        { product: 'casino', turnover: m(175000), ggr: m(12900), bets: 270, players: 88 },
      ],
    },
    previous: {
      from: '2026-12-14T18:30:00.000Z',
      to: '2026-12-15T18:30:00.000Z',
      points: times(24, () => ({ ...slot, ngr: m(1700) })),
      totals: { ngr: m(41200), ggr: m(44000) },
      products: [{ product: 'sports', turnover: m(280000), ggr: m(24100), bets: 290, players: 130 }],
    },
    previousSameTime: { ngr: m(29400), ggr: m(33100), turnover: m(402000), deposits: m(162000), withdrawals: m(131500), activePlayers: 188, newPlayers: 6, firstDeposits: 5, returningPlayers: 160 },
  }
}

const ops = (quiet: boolean, money = true) => ({
  pendingWithdrawalRequests: quiet ? 0 : 4, pendingWithdrawalAmount: money ? (quiet ? 0 : 15900) : null, oldestPendingWithdrawalAt: quiet ? null : ago(134),
  pendingDepositRequests: quiet ? 0 : 4, pendingDepositAmount: money ? (quiet ? 0 : 16000) : null, oldestPendingDepositAt: quiet ? null : ago(38),
  pendingPayoutAccounts: quiet ? 0 : 2, staleSportsBets: quiet ? 0 : 18, staleSportsEvents: 2, staleSportsHours: 24,
  stuckCasinoRounds: quiet ? 0 : 2, casinoStuckMinutes: 30, overdueMatkaBets: 0, overdueMatkaMarkets: 0,
  onlineNow: quiet ? 0 : 38, money, leftOut: [],
  directDeposits: money ? 0 : null, manualDeposits: money ? 0 : null, directWithdrawals: money ? 0 : null, manualWithdrawals: money ? 0 : null,
})

const INSIGHTS = {
  openExposure: 141915,
  riskEvents: [
    { key: 'sports:e1', product: 'sports', label: 'Northgate City v Eastfield Athletic', detail: 'Football', startsAt: null, exposure: 32535, bets: 24, players: 10 },
    { key: 'matka:m1', product: 'matka', label: 'Kalyan', detail: 'close', startsAt: null, exposure: 12000, bets: 4, players: 2 },
  ],
  bigBets: [
    { id: 'sports:b1', product: 'sports', userId: 746, username: 'rakesh001', agent: null, label: 'India v Australia', amount: 5000, outcome: 'won', playerPl: 4000, placedAt: ago(60) },
    { id: 'casino:b2', product: 'casino', userId: 747, username: 'casinofan', agent: null, label: 'Aviator', amount: 4000, outcome: 'lost', playerPl: -4000, placedAt: ago(90) },
  ],
  topWinners: [{ userId: 746, username: 'rakesh001', agent: null, profit: 18450, staked: 1100, bets: 12 }],
}
const QUIET_INSIGHTS = { openExposure: 0, riskEvents: [], bigBets: [], topWinners: [] }

interface Setup { perms?: typeof ALL; quiet?: boolean; money?: boolean; platformWide?: boolean; off?: string[] }
const asks: string[] = []

/** Fills every field a document asks for: the stub's value where it has one, 0 otherwise. */
function fill(set: SelectionSetNode | undefined, v: unknown): unknown {
  if (!set) return v === undefined ? 0 : v
  if (v === null) return null
  if (Array.isArray(v)) return v.map((x) => fill(set, x))
  const o = (v ?? {}) as Record<string, unknown>
  return Object.fromEntries(set.selections.map((sel) => {
    const f = sel as FieldNode
    return [f.name.value, f.name.value === '__typename' ? 'T' : fill(f.selectionSet, o[f.name.value])]
  }))
}

function mount({ perms = ALL, quiet = false, money = true, platformWide = false, off = [] }: Setup = {}) {
  useAuthStore.setState({ permissions: perms })
  useModuleAccessStore.getState().setModulesOff(off as never)
  useDashboardStore.getState().setDateRangePreset('today')
  asks.length = 0
  const replies: Record<string, unknown> = {
    DashboardPace: pace(quiet, money),
    DashboardOperations: ops(quiet, money),
    DashboardRealtimeSnapshot: { at: ago(0), activeBets: quiet ? 0 : 125, depositsLastHour: money ? 24500 : null, withdrawalsLastHour: money ? 8000 : null, money },
    DashboardInsights: quiet ? QUIET_INSIGHTS : INSIGHTS,
    DashboardExposureByMarket: { at: ago(0), markets: quiet ? [] : [{ key: 'football', product: 'sports', label: 'Football', amount: 70000 }, { key: 'cricket', product: 'sports', label: 'Cricket', amount: 30000 }] },
    DashboardAgentsTab: { network: { active: 12, playersUnderAgents: 300 }, commissionTotal: 12840, commissionByDomain: [], leaderboard: [{ agentId: 'a1', username: 'agent_rohit', scheme: 'SHARING', activePlayers: 19, ggr: 14200 }] },
    DashboardWhitelabels: { currency: 'INR', leftOut: ['Acebook'], rows: [
      { id: 'wl2', name: 'Demo Club', currency: 'INR', ngr: 38150, ggr: 41350, turnover: 486200, ngrPrevious: 29400, activePlayers: 214, pendingWithdrawals: 4, pendingWithdrawalAmount: 15900 },
      { id: 'wl1', name: 'Rosebet', currency: 'INR', ngr: 52400, ggr: 61800, turnover: 702400, ngrPrevious: 41000, activePlayers: 268, pendingWithdrawals: 0, pendingWithdrawalAmount: 0 },
    ] },
  }
  const link = new ApolloLink((operation) => new Observable((observer) => {
    asks.push(operation.operationName)
    const root = (operation.query.definitions[0] as OperationDefinitionNode).selectionSet.selections[0] as FieldNode
    const timer = setTimeout(() => {
      observer.next({ data: { [root.name.value]: fill(root.selectionSet, replies[operation.operationName]) } })
      observer.complete()
    }, 1)
    return () => clearTimeout(timer)
  }))
  return render(
    <MemoryRouter>
      <ApolloProvider client={new ApolloClient({ link, cache: new InMemoryCache() })}>
        <DashboardHome platformWide={platformWide} />
      </ApolloProvider>
    </MemoryRouter>,
  )
}

const region = (name: string) => screen.getByRole('region', { name })
const absent = (name: string) => assert.ok(!screen.queryByRole('region', { name }), `no ${name}`)
const drawer = () => screen.queryByTestId('drawer')?.textContent

beforeEach(() => { asks.length = 0 })
afterEach(() => {
  cleanup()
  useModuleAccessStore.getState().setModulesOff([])
})

describe('DashboardHome', () => {
  test('a busy whitelabel admin sees every block, NGR from the pace totals against yesterday by 18:34', async () => {
    mount()
    const hero = region('Net revenue')
    await within(hero).findByRole('button', { name: /Net revenue \(NGR\)\s*₹38,000/ })
    assert.ok(within(hero).getByText('vs yesterday by 18:34'))
    assert.match(hero.textContent ?? '', /₹8,600 · \+29\.3%/)
    for (const name of ['Cash flow', 'Players', 'Live risk', 'Products', 'Bets', 'Agents']) assert.ok(region(name), name)
    absent('Whitelabels')
    const chips = screen.getByRole('list', { name: 'Needs you now' })
    assert.match(chips.textContent ?? '', /Withdrawals waiting4₹15,900Oldest 2 h 14 min/)
    assert.ok(within(chips).getByText('Sports bets unsettled'))
    assert.ok(!within(chips).queryByText('Overdue Matka bets'), 'a queue with nothing waiting has no chip')
    assert.match(screen.getByText(/open bets/).closest('span')!.parentElement!.textContent ?? '', /38 online.*125 open bets.*₹24,500 in · ₹8,000 out, last hour/)
    assert.ok(within(region('Live risk')).getByText('Football 70% · Cricket 30%'))
  })

  test('a click on a chip, a figure or a row asks the drawer for its key', async () => {
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /Withdrawals waiting/ }))
    assert.equal(drawer(), 'queue:wd')
    fireEvent.click(within(screen.getByRole('group', { name: 'Revenue figures' })).getByRole('button', { name: /^GGR/ }))
    assert.equal(drawer(), 'metric:ggr')
    fireEvent.click(await within(region('Bets')).findByRole('button', { name: /rakesh001/ }))
    assert.equal(drawer(), 'player:746')
    fireEvent.click(within(region('Live risk')).getByRole('button', { name: /Northgate City/ }))
    assert.equal(drawer(), 'event:sports:e1')
    fireEvent.click(within(region('Net revenue')).getByRole('button', { name: /Net revenue \(NGR\)/ }))
    assert.equal(drawer(), 'metric:ngr')
  })

  test('a quiet day: grey zeros with yesterday by now, the ghost note, all clear, and no percent of nothing', async () => {
    mount({ quiet: true })
    const hero = region('Net revenue')
    await within(hero).findByText('Nothing settled yet today')
    assert.match(hero.textContent ?? '', /Yesterday by 18:34: ₹29,400 · whole day ₹41,200/)
    assert.ok(within(hero).getByRole('button', { name: /See last 7 days/ }))
    assert.ok(await screen.findByText('All clear'))
    assert.ok(within(region('Cash flow')).getByText('No money in or out yet today'))
    assert.ok(within(region('Players')).getByText('Nobody has played yet today'))
    assert.ok(within(region('Products')).getByText('No settled bets yet today'))
    assert.ok(within(region('Live risk')).getByText('No open bets'))
    const text = document.body.textContent ?? ''
    assert.doesNotMatch(text, /[+−]\s?\d[\d.,]*%/, 'no change in percent')
    assert.doesNotMatch(text, /100%/)
    fireEvent.click(within(hero).getByRole('button', { name: /See last 7 days/ }))
    assert.equal(useDashboardStore.getState().filters.dateRange.preset, 'last7days')
  })

  test('customer support: no revenue or cash, chips with counts and no amounts, and no money asked for', async () => {
    mount({ perms: SUPPORT, money: false })
    const chips = await screen.findByRole('list', { name: 'Needs you now' })
    absent('Net revenue')
    absent('Cash flow')
    absent('Products')
    absent('Live risk')
    assert.ok(region('Players'))
    assert.doesNotMatch(chips.textContent ?? '', /₹/)
    assert.ok(within(chips).getByText('Withdrawals waiting'))
    assert.ok(!within(chips).queryByText('Sports bets unsettled'), 'no sports rights, no sports chip')
    await waitFor(() => assert.ok(asks.includes('DashboardPace')))
    for (const name of ['DashboardInsights', 'DashboardExposureByMarket', 'DashboardWhitelabels', 'DashboardKPIs']) assert.ok(!asks.includes(name), name)
    assert.doesNotMatch(document.body.textContent ?? '', /in · .* out, last hour/)
  })

  test('finance: revenue, cash and products, no players or risk', async () => {
    mount({ perms: FINANCE })
    await within(region('Net revenue')).findByRole('button', { name: /₹38,000/ })
    assert.ok(region('Cash flow'))
    assert.ok(region('Products'))
    absent('Players')
    absent('Live risk')
    absent('Whitelabels')
  })

  test('a Super Admin in "All whitelabels" gets the whitelabels, sorted by NGR, and is told who is left out', async () => {
    mount({ platformWide: true })
    const table = await within(region('Whitelabels')).findByRole('table')
    const names = within(table).getAllByRole('button').map((b) => b.textContent)
    assert.deepEqual(names, ['Rosebet', 'Demo Club'])
    assert.ok(await screen.findByText('Figures leave out Acebook: its data could not be read or converted.'))
    fireEvent.click(within(table).getByRole('button', { name: 'Demo Club' }))
    assert.equal(drawer(), 'wl:wl2')
  })

  test('switched-off modules take their blocks, chips, events and bets with them', async () => {
    mount({ off: ['casino', 'matka', 'agents'] })
    const bets = await within(await screen.findByRole('region', { name: 'Bets' })).findByText('rakesh001')
    assert.ok(bets)
    assert.ok(!screen.queryByText('casinofan'))
    assert.ok(!within(region('Live risk')).queryByText('Kalyan'))
    absent('Agents')
    assert.ok(!screen.queryByText('Stuck casino rounds'))
  })
})
