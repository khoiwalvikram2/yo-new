/**
 * The dashboard against stubbed replies: the three small cards and the two wide ones carry the page's own figures,
 * leave out what the queries cannot give (no oldest-wait chip, no cleared share), never show a zero the data did not
 * send (loading, a failed query, an empty daily answer), and the period control moves the
 * dashboard store's range.
 */
import { afterEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ApolloClient, ApolloLink, ApolloProvider, InMemoryCache, Observable } from '@apollo/client'
import dayjs from 'dayjs'
import { useDashboardStore } from '@/state/dashboardStore'
import { ROUTES } from '@/shared/core/constants'
import { DashboardHome } from './DashboardHome'
import { DashboardHead } from './DashboardHead'

/* The display currency's rate, so a test can tell converted figures from counts. */
const currency = vi.hoisted(() => ({ rate: 1 }))
vi.mock('@/shared/core/CurrencyContext', () => ({
  useCurrency: () => ({
    convertFromWhitelabelCurrency: (amount: number) => amount * currency.rate,
    getCurrencySymbol: () => '₹',
    selectedCurrency: 'INR',
  }),
}))

/* The IST clock, held still where a test sets it. */
const clock = vi.hoisted(() => ({ at: null as number | null }))
vi.mock('@/shared/utils/date', async (importOriginal) => {
  const mod = await importOriginal<typeof import('@/shared/utils/date')>()
  const { default: dj } = await import('dayjs')
  return { ...mod, nowIST: () => (clock.at === null ? mod.nowIST() : dj(clock.at).tz(mod.DEFAULT_ADMIN_TZ)) }
})

afterEach(() => {
  cleanup()
  currency.rate = 1
  clock.at = null
  vi.useRealTimers()
})

const KPIS = (ngr: number, netDeposits: number) => ({ __typename: 'OverviewKPIs', ngr, netDeposits })
const OPERATIONS = {
  __typename: 'DashboardOperations', directWithdrawals: 60000, manualWithdrawals: 40000,
  pendingWithdrawalRequests: 12, pendingWithdrawalAmount: 100000, onlineNow: 8412,
}
const todayKey = () => dayjs().tz('Asia/Kolkata').format('YYYY-MM-DD')
const TREND = (date: string) => ({ __typename: 'DashboardTrend', date, ngr: 5000, activePlayers: 900, deposits: 120000, withdrawals: 80000 })
/** The daily answer: its days, and the whitelabels "All whitelabels" mode left out of them. */
const SERIES = (days: object[], leftOut: string[] = []) => ({ __typename: 'DashboardTrendSeries', days, leftOut })

type Reply = { data: object } | 'fail' | 'never'
interface Replies { kpis?: object[] | 'never'; kpiErrors?: boolean; ops?: Reply; trends?: Reply }
const asks: { name: string; variables: Record<string, unknown> }[] = []

function mount(ui = <DashboardHome />, replies: Replies = {}) {
  const kpis = replies.kpis ?? [KPIS(486000, 300), KPIS(432000, 275)]
  let kpiCalls = 0
  asks.length = 0
  const link = new ApolloLink((operation) => new Observable((observer) => {
    const name = operation.operationName
    asks.push({ name, variables: operation.variables })
    const reply: Reply =
      name === 'DashboardKPIs' || name === 'DashboardPreviousKPIs'
        ? (kpis === 'never' ? 'never' : {
          data: { overviewKPIs: kpis[Math.min(kpiCalls++, kpis.length - 1)] },
          ...(replies.kpiErrors && name === 'DashboardKPIs' ? { errors: [{ message: 'Casino figures unavailable' }] } : {}),
        })
      : name === 'DashboardOperations' ? replies.ops ?? { data: { dashboardOperations: OPERATIONS } }
      : replies.trends ?? { data: { dashboardTrendSeries: SERIES([TREND(todayKey())]) } }
    if (reply === 'never') return () => {}
    const timer = setTimeout(() => {
      if (reply === 'fail') observer.error(new Error('Forbidden'))
      else { observer.next(reply); observer.complete() }
    }, 1)
    return () => clearTimeout(timer)
  }))
  return render(
    <MemoryRouter>
      <ApolloProvider client={new ApolloClient({ link, cache: new InMemoryCache() })}>{ui}</ApolloProvider>
    </MemoryRouter>,
  )
}

const card = (name: string) => screen.getByRole('region', { name })

describe('DashboardHome', () => {
  test('the cards show the queries\' figures and nothing the data cannot give', async () => {
    useDashboardStore.getState().setDateRangePreset('today')
    mount()
    const queue = card('Payout queue')
    await within(queue).findByText('12')
    assert.equal(within(queue).getByRole('link', { name: 'Payout queue' }).getAttribute('href'), ROUTES.PAYMENTS_WITHDRAWALS)
    assert.match(within(queue).getByText('12').parentElement?.textContent ?? '', /12 requests/)
    // The queue waits now while the paid figures are the period's: no share of the two, and no oldest-wait chip.
    assert.equal(within(queue).queryByText(/cleared/) === null, true)
    assert.equal(within(queue).queryByRole('img') === null, true)
    assert.equal(screen.queryByText(/oldest/i) === null, true)

    const revenue = card('Net revenue')
    await within(revenue).findByText('Live: updates every minute.')
    assert.ok(screen.getByRole('heading', { level: 3, name: 'Net revenue' }))
    // While today runs the server counts yesterday's bets up to this time, so the pill compares like with like.
    assert.match((await within(revenue).findByText('vs this time yesterday')).textContent ?? '', /12\.5%/)
    const flow = card('Deposits and withdrawals')
    assert.match((await within(flow).findByText(/net/)).textContent ?? '', /9\.1%.*net/)
    assert.ok(within(flow).getByText('vs this time yesterday'))
    assert.ok(card('Paid out by method'))
    assert.ok(await screen.findByRole('group', { name: /Deposits and withdrawals by day/ }))
  })

  test('while the queries load, no card shows a zero or says nothing was paid out', () => {
    useDashboardStore.getState().setDateRangePreset('today')
    mount(<DashboardHome />, { ops: 'never', trends: 'never', kpis: 'never' })
    for (const name of ['Net revenue', 'Payout queue', 'Players online', 'Deposits and withdrawals', 'Paid out by method']) {
      assert.equal(card(name).getAttribute('aria-busy'), 'true', name)
      assert.doesNotMatch(card(name).textContent ?? '', /\d/, name)
    }
    assert.equal(screen.queryByText(/Nothing paid out/) === null, true)
  })

  test('a failed operations query says so in its cards instead of showing zeros', async () => {
    useDashboardStore.getState().setDateRangePreset('today')
    mount(<DashboardHome />, { ops: 'fail' })
    for (const name of ['Payout queue', 'Players online', 'Paid out by method']) {
      await within(card(name)).findByText('Could not load these figures.')
      assert.doesNotMatch(card(name).textContent ?? '', /\d/, name)
    }
    assert.equal(screen.queryByText(/Nothing paid out/) === null, true)
    // The cards fed by the other queries still draw.
    await within(card('Deposits and withdrawals')).findByText('vs this time yesterday')
  })

  test('"Nothing paid out" only when the period really paid nothing', async () => {
    useDashboardStore.getState().setDateRangePreset('today')
    mount(<DashboardHome />, { ops: { data: { dashboardOperations: { ...OPERATIONS, directWithdrawals: 0, manualWithdrawals: 0 } } } })
    assert.ok(await within(card('Paid out by method')).findByText('Nothing paid out in this period.'))
  })

  test('with all whitelabels an empty daily answer is a line in each chart\'s place, not flat zeros', async () => {
    useDashboardStore.getState().setDateRangePreset('today')
    mount(<DashboardHome platformWide />, { trends: { data: { dashboardTrendSeries: SERIES([]) } } })
    for (const name of ['Net revenue', 'Players online', 'Deposits and withdrawals']) {
      assert.ok(await within(card(name)).findByText('No daily figures for these days in any whitelabel.'), name)
    }
    assert.equal(screen.queryAllByRole('group', { name: /by day/ }).length, 0)
  })

  test('a whitelabel with no daily figures says so too', async () => {
    useDashboardStore.getState().setDateRangePreset('today')
    mount(<DashboardHome />, { trends: { data: { dashboardTrendSeries: SERIES([]) } } })
    assert.equal((await screen.findAllByText('No daily figures for these days.')).length, 3)
  })

  test('with all whitelabels, the whitelabels the figures leave out are named once, in one line before the cards', async () => {
    useDashboardStore.getState().setDateRangePreset('today')
    const kpis = { ...KPIS(486000, 300), leftOut: ['Demo Club'] }
    mount(<DashboardHome platformWide />, {
      kpis: [kpis, kpis],
      trends: { data: { dashboardTrendSeries: SERIES([TREND(todayKey())], ['Demo Club', 'Royal Bet']) } },
    })
    const line = await screen.findByText('Figures leave out Demo Club and Royal Bet: their data could not be read or converted.')
    assert.equal(screen.getAllByText(/^Figures leave out/).length, 1)
    assert.ok(line.compareDocumentPosition(card('Net revenue')) & Node.DOCUMENT_POSITION_FOLLOWING, 'the line comes before the cards')
    // The figures that were read still show.
    await within(card('Payout queue')).findByText('12')
  })

  test('a whitelabel the operations figures leave out (money and counts alike) is named too', async () => {
    useDashboardStore.getState().setDateRangePreset('today')
    mount(<DashboardHome platformWide />, { ops: { data: { dashboardOperations: { ...OPERATIONS, leftOut: ['Demo Club'] } } } })
    assert.ok(await screen.findByText('Figures leave out Demo Club: its data could not be read or converted.'))
  })

  test('no comparison pill when this period and the one before leave out different whitelabels', async () => {
    useDashboardStore.getState().setDateRangePreset('today')
    mount(<DashboardHome platformWide />, {
      kpis: [{ ...KPIS(486000, 300), leftOut: ['Royal Bet'] }, { ...KPIS(432000, 275), leftOut: [] }],
    })
    await screen.findByText('Figures leave out Royal Bet: its data could not be read or converted.')
    await within(card('Net revenue')).findByText('Live: updates every minute.')
    await within(card('Payout queue')).findByText('12')
    await screen.findByRole('group', { name: /Deposits and withdrawals by day/ })
    // The two totals are not like with like: no "+12.5%" and no "vs this time yesterday".
    assert.equal(screen.queryByText('vs this time yesterday') === null, true)
    assert.equal(screen.queryByText(/12\.5%/) === null, true)
  })

  test('the pills stay when both periods leave out the same whitelabels', async () => {
    useDashboardStore.getState().setDateRangePreset('today')
    mount(<DashboardHome platformWide />, {
      kpis: [{ ...KPIS(486000, 300), leftOut: ['Royal Bet'] }, { ...KPIS(432000, 275), leftOut: ['Royal Bet'] }],
    })
    assert.match((await within(card('Net revenue')).findByText('vs this time yesterday')).textContent ?? '', /12\.5%/)
  })

  test('a part the figures could not read is named in one line, and the comparison pills hide', async () => {
    useDashboardStore.getState().setDateRangePreset('today')
    mount(<DashboardHome />, {
      kpis: [{ ...KPIS(486000, 300), leftOut: [], unread: ['Commission'] }, { ...KPIS(432000, 275), leftOut: [], unread: [] }],
      trends: { data: { dashboardTrendSeries: { ...SERIES([TREND(todayKey())]), unread: ['Bonus'] } } },
    })
    const line = await screen.findByText('Commission and Bonus could not be read; the figures that use them leave them out.')
    assert.ok(line.compareDocumentPosition(card('Net revenue')) & Node.DOCUMENT_POSITION_FOLLOWING, 'the line comes before the cards')
    await within(card('Net revenue')).findByText('Live: updates every minute.')
    await screen.findByRole('group', { name: /Deposits and withdrawals by day/ })
    assert.equal(screen.queryByText('vs this time yesterday') === null, true)
    // The figure itself still shows.
    assert.ok(within(card('Payout queue')).getByText('12'))
  })

  test('an earlier period with a part it could not read hides the pills and names nothing for this one', async () => {
    useDashboardStore.getState().setDateRangePreset('today')
    mount(<DashboardHome />, {
      kpis: [{ ...KPIS(486000, 300), leftOut: [], unread: [] }, { ...KPIS(432000, 275), leftOut: [], unread: ['Sports'] }],
    })
    await within(card('Net revenue')).findByText('Live: updates every minute.')
    await within(card('Payout queue')).findByText('12')
    await screen.findByRole('group', { name: /Deposits and withdrawals by day/ })
    assert.equal(screen.queryByText('vs this time yesterday') === null, true)
    assert.equal(screen.queryByText(/could not be read/) === null, true)
  })

  test('nothing is said when no whitelabel is left out', async () => {
    useDashboardStore.getState().setDateRangePreset('today')
    mount(<DashboardHome platformWide />, {
      kpis: [{ ...KPIS(486000, 300), leftOut: [] }, { ...KPIS(432000, 275), leftOut: [] }],
      ops: { data: { dashboardOperations: { ...OPERATIONS, leftOut: [] } } },
    })
    await within(card('Payout queue')).findByText('12')
    await screen.findByRole('group', { name: /Deposits and withdrawals by day/ })
    assert.equal(screen.queryByText(/leave out/) === null, true)
  })

  test('player counts stay counts in another display currency; money is converted', async () => {
    useDashboardStore.getState().setDateRangePreset('today')
    currency.rate = 2
    mount()
    const players = await screen.findByRole('group', { name: /Active players by day/ })
    fireEvent.keyDown(players, { key: 'ArrowRight' })
    assert.ok(within(card('Players online')).getAllByText(/^900 active · /).length > 0)

    const dots = screen.getByRole('group', { name: /Net revenue by day/ })
    fireEvent.keyDown(dots, { key: 'ArrowRight' })
    assert.ok(within(card('Net revenue')).getAllByText(/^≈ \+₹10,000 est\. · /).length > 0)
  })

  test('the net revenue dots are estimates and say nothing until one is picked', async () => {
    useDashboardStore.getState().setDateRangePreset('today')
    mount()
    const dots = await screen.findByRole('group', { name: /estimated/ })
    assert.doesNotMatch(dots.textContent ?? '', /₹/)
  })

  test('a period the control has no button for is named in the comparison and the methods card', async () => {
    useDashboardStore.getState().setDateRangePreset('lastMonth')
    mount()
    const range = /^vs \d{1,2} [A-Z][a-z]{2}( \d{4})? – \d{1,2} [A-Z][a-z]{2}( \d{4})?$/
    // A finished period is whole days on both sides, so the net revenue pill shows.
    assert.ok(await within(card('Net revenue')).findByText(range))
    assert.ok(within(card('Net revenue')).getByText(/12\.5%/))
    assert.match(within(card('Paid out by method')).getByText(/^Last month · /).textContent ?? '', /^Last month · ₹1L$/)
    const trends = asks.find((a) => a.name === 'DashboardTrendSeries')
    const end = dayjs(String((trends?.variables.dateRange as { dateTo: string }).dateTo)).tz('Asia/Kolkata')
    assert.equal(end.format('YYYY-MM-DD'), dayjs().tz('Asia/Kolkata').subtract(1, 'month').endOf('month').format('YYYY-MM-DD'))
  })

  test('the charts move on to the new IST day while the page stays open', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    clock.at = Date.parse('2026-12-05T18:29:00.000Z') // 5 Dec, 11:59 PM IST
    useDashboardStore.getState().setDateRange({ preset: 'custom', dateFrom: '2026-11-30T18:30:00.000Z', dateTo: '2026-12-12T18:29:59.999Z' })
    mount()
    const lastDay = () => {
      const ask = asks.filter((a) => a.name === 'DashboardTrendSeries').at(-1)
      return dayjs(String((ask?.variables.dateRange as { dateTo: string }).dateTo)).tz('Asia/Kolkata').format('YYYY-MM-DD')
    }
    await waitFor(() => assert.equal(lastDay(), '2026-12-05'))
    clock.at = Date.parse('2026-12-05T18:31:00.000Z') // 6 Dec, 12:01 AM IST
    act(() => { vi.advanceTimersByTime(30_000) })
    await waitFor(() => assert.equal(lastDay(), '2026-12-06'))
  })
})

describe('DashboardHead', () => {
  test('the period control sets the dashboard store range', () => {
    useDashboardStore.getState().setDateRangePreset('today')
    mount(<DashboardHead name="aarav mehta" />)
    fireEvent.click(screen.getByRole('button', { name: '7 days' }))
    assert.equal(useDashboardStore.getState().filters.dateRange.preset, 'last7days')
    assert.match(screen.getByRole('heading', { level: 2 }).textContent ?? '', /^Good (morning|afternoon|evening), Aarav$/)
  })

  test('without the period control (other tabs keep the period button) the head shows no Today / 7 days / 30 days', () => {
    mount(<DashboardHead name="aarav mehta" period={false} />)
    assert.equal(screen.queryByRole('button', { name: '7 days' }) === null, true)
  })

  test('a stored period the control has no button for is shown as text beside it', () => {
    useDashboardStore.getState().setDateRangePreset('lastMonth')
    mount(<DashboardHead name="aarav" />)
    assert.match(screen.getByText(/^Last month · /).textContent ?? '', /^Last month · \d{1,2} [A-Z][a-z]{2} – \d{1,2} [A-Z][a-z]{2}$/)
    for (const name of ['Today', '7 days', '30 days']) {
      assert.equal(screen.getByRole('button', { name }).getAttribute('aria-pressed'), 'false')
    }
  })

  test('the date line carries the scope, for phones where the toolbar hides its second line', () => {
    mount(<DashboardHead name="aarav" scope="All whitelabels" />)
    assert.match(screen.getByText(/IST/).textContent ?? '', /IST · All whitelabels$/)
  })

  test('the live dot goes when the figures come back with errors', async () => {
    useDashboardStore.getState().setDateRangePreset('today')
    mount(<DashboardHome />, { kpiErrors: true })
    await within(card('Payout queue')).findByText('12')
    await within(card('Deposits and withdrawals')).findByText('vs this time yesterday')
    assert.equal(within(card('Net revenue')).queryByText('Live: updates every minute.') === null, true)
  })

  test('the earlier window is asked for with a slim query that is not kept in the cache', async () => {
    useDashboardStore.getState().setDateRangePreset('today')
    mount()
    await within(card('Deposits and withdrawals')).findByText('vs this time yesterday')
    const prev = asks.find((a) => a.name === 'DashboardPreviousKPIs')
    assert.ok(prev, 'previous-window query sent')
    const to = Date.parse(String((prev?.variables.dateRange as { dateTo: string }).dateTo))
    assert.equal(to % 300_000, 0)
  })
})
