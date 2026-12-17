/**
 * The player profile's QTech tab: QT's own rounds, transactions and NGR for the player over the profile
 * period, read live through admin-backend. Covers what each view asks for, cursor paging, the round drawer,
 * the history-page button and the failed and not-set-up states.
 */
import assert from 'node:assert/strict'
import { afterEach, beforeEach, test, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ApolloLink, InMemoryCache, Observable } from '@apollo/client'
import { MockedProvider } from '@apollo/client/testing'
import { qtechNgrData, qtechRoundData, qtechRoundDetailData, qtechTransactionData } from '@/modules/qtech/qtechTestData'
import { QTechTab } from './QTechTab'

const feedback = vi.hoisted(() => ({ toast: vi.fn() }))
const auth = vi.hoisted(() => ({
  state: { permissions: [{ domain: 'casino.bets', actions: ['view'] }], agent: undefined as { allowedDomains: string[] } | undefined },
}))

vi.mock('@/ui/components/toast', () => ({ toast: feedback.toast }))
vi.mock('@/shared/core/authStore', () => ({
  useAuthStore: (selector: (state: typeof auth.state) => unknown) => selector(auth.state),
}))
vi.mock('@/shared/core/CurrencyContext', () => ({
  useCurrency: () => ({ formatAmount: (amount: number, currency = 'INR') => `${currency} ${amount.toFixed(2)}` }),
}))
vi.mock('@/shared/core/useFormatDate', async () => {
  const { formatInTimeZone } = await import('@/shared/utils/date')
  return {
    useFormatDate: () => ({
      formatDate: (value: string, pattern = 'dd MMM yyyy') => formatInTimeZone(value, pattern, 'Asia/Kolkata'),
      formatTime: (value: string, pattern = 'HH:mm') => formatInTimeZone(value, pattern, 'Asia/Kolkata'),
    }),
  }
})

type Call = { operation: string | undefined; variables: Record<string, unknown> }
let calls: Call[]
/** Set to an error message to make every QTech read fail with it. */
let failWith: string | null
/** Rounds QT holds for the player; pages are cut from it, 20 a page, with cursors "c2", "c3", … */
let roundCount: number
let ngr: ReturnType<typeof qtechNgrData>
let serviceUrl: string | null

const of = (operation: string) => calls.filter((call) => call.operation === operation)

function pageOf<T>(count: number, variables: Record<string, unknown>, make: (index: number) => T, typename: string) {
  const size = Number(variables.pageSize)
  const page = variables.cursor ? Number(String(variables.cursor).slice(1)) : 1
  const start = (page - 1) * size
  const items = Array.from({ length: Math.max(0, Math.min(size, count - start)) }, (_, offset) => make(start + offset + 1))
  return { __typename: typename, items, totalCount: count, nextCursor: start + size < count ? `c${page + 1}` : null }
}

function mount(props = { playerId: 'player-1', dateRange: 'all_time', dateFrom: null as string | null, dateTo: null as string | null }) {
  const local = calls
  const link = new ApolloLink((operation) => new Observable((observer) => {
    const variables = structuredClone(operation.variables)
    local.push({ operation: operation.operationName, variables })
    queueMicrotask(() => {
      if (failWith) { observer.next({ errors: [{ message: failWith }] }); observer.complete(); return }
      switch (operation.operationName) {
        case 'QtechGameRounds':
          observer.next({ data: { qtechGameRounds: pageOf(roundCount, variables, (index) => qtechRoundData(index), 'QtechRoundsPage') } }); break
        case 'QtechGameTransactions':
          observer.next({ data: { qtechGameTransactions: pageOf(3, variables, (index) => qtechTransactionData(index, index === 2 ? { type: 'PAYOUT', amount: 150 } : {}), 'QtechTransactionsPage') } }); break
        case 'QtechPlayerNgr':
          observer.next({ data: { qtechPlayerNgr: ngr } }); break
        case 'QtechRoundDetail':
          observer.next({ data: { qtechRoundDetail: qtechRoundDetailData({ roundId: String(variables.roundId) }) } }); break
        case 'QtechPlayerServiceUrl':
          observer.next(serviceUrl === null ? { errors: [{ message: 'QTech did not answer in time. Try again.' }] } : { data: { qtechPlayerServiceUrl: { __typename: 'QtechServiceUrl', url: serviceUrl } } }); break
        default:
          observer.next({ errors: [{ message: `unexpected operation ${operation.operationName}` }] })
      }
      observer.complete()
    })
  }))
  const tree = (next: typeof props) => <MockedProvider cache={new InMemoryCache()} link={link}><QTechTab {...next} /></MockedProvider>
  const view = render(tree(props))
  return { ...view, setProps: (next: typeof props) => view.rerender(tree(next)) }
}

beforeEach(() => {
  calls = []; failWith = null; roundCount = 45; ngr = qtechNgrData(); serviceUrl = 'https://history.qt.example.com/player?token=abc'
  feedback.toast.mockReset()
})
afterEach(() => { vi.restoreAllMocks() })

const roundsTable = () => screen.findByRole('table', { name: 'QTech game rounds' })
const bodyRows = (table: HTMLElement) => within(table).getAllByRole('row').slice(1)

test('it opens on Game Rounds and reads the first page; "All time" reads the default window and says so', async () => {
  mount()
  const table = await roundsTable()
  assert.deepEqual(calls, [{ operation: 'QtechGameRounds', variables: { playerId: 'player-1', dateFrom: null, dateTo: null, pageSize: 20, cursor: null } }])
  await waitFor(() => assert.equal(bodyRows(table).length, 20))
  assert.ok(screen.getByText('Showing the last 30 days. Choose a period above to read other dates.'))
  assert.ok(screen.getByText('45 rounds'))
})

test('a round row shows the round, its game, the money and its status', async () => {
  roundCount = 1
  mount()
  const table = await roundsTable()
  await waitFor(() => assert.equal(bodyRows(table).length, 1))
  assert.deepEqual(within(table).getAllByRole('columnheader').map((header) => header.textContent), [
    'Started', 'Ended', 'Round', 'Game', 'Provider', 'Client', 'Bet', 'Payout', 'Player Result', 'Status', 'Bonus Bet', 'JP Contribution', 'JP Payout', 'Details',
  ])
  const row = within(bodyRows(table)[0])
  row.getByText('qt-round-1'); row.getByText('prov-1'); row.getByText('Book of Riches'); row.getByText('OGS-1429uncharted')
  row.getByText('OGS'); row.getByText('Casino / Slot / 5reel'); row.getByText('Html5'); row.getByText('Mobile')
  row.getByText('INR 100.00'); row.getByText('INR 150.00'); row.getByText('+INR 50.00'); row.getByText('Completed')
  assert.equal(row.getAllByText('08 Dec 2026').length, 2, 'the start and the end'); row.getByText('11:30:00'); row.getByText('11:30:05')
})

test('the chosen period is sent as it is, with no default-window note', async () => {
  mount({ playerId: 'player-1', dateRange: 'custom', dateFrom: '2026-12-01', dateTo: '2026-12-05' })
  await roundsTable()
  assert.deepEqual(calls[0].variables, { playerId: 'player-1', dateFrom: '2026-12-01', dateTo: '2026-12-05', pageSize: 20, cursor: null })
  assert.equal(screen.queryByText(/Showing the last 30 days/), null)
})

test('Next and Previous walk QT\'s cursors, and the last page has no Next', async () => {
  mount()
  const table = await roundsTable()
  await waitFor(() => assert.equal(bodyRows(table).length, 20))
  const next = () => screen.getByRole('button', { name: 'Next page' }) as HTMLButtonElement
  const previous = () => screen.getByRole('button', { name: 'Previous page' }) as HTMLButtonElement
  assert.equal(previous().disabled, true)
  assert.ok(screen.getByText('Page 1'))

  fireEvent.click(next())
  await waitFor(() => assert.equal(of('QtechGameRounds').at(-1)?.variables.cursor, 'c2'))
  await screen.findByText('qt-round-21')
  assert.ok(screen.getByText('Page 2'))

  fireEvent.click(next())
  await waitFor(() => assert.equal(of('QtechGameRounds').at(-1)?.variables.cursor, 'c3'))
  await screen.findByText('qt-round-41')
  await waitFor(() => assert.equal(bodyRows(screen.getByRole('table', { name: 'QTech game rounds' })).length, 5))
  assert.equal(next().disabled, true)

  fireEvent.click(previous())
  await waitFor(() => assert.equal(of('QtechGameRounds').at(-1)?.variables.cursor, 'c2'))
  fireEvent.click(previous())
  await waitFor(() => assert.equal(of('QtechGameRounds').at(-1)?.variables.cursor, null))
  await screen.findByText('qt-round-1')
  assert.equal(previous().disabled, true)
})

test('a new period starts again from the first page', async () => {
  const view = mount()
  await roundsTable()
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
  await screen.findByText('qt-round-21')
  view.setProps({ playerId: 'player-1', dateRange: 'custom', dateFrom: '2026-12-01', dateTo: '2026-12-05' })
  await waitFor(() => assert.deepEqual(of('QtechGameRounds').at(-1)?.variables, { playerId: 'player-1', dateFrom: '2026-12-01', dateTo: '2026-12-05', pageSize: 20, cursor: null }))
  await screen.findByText('Page 1')
})

test('View on a round opens QT\'s record of it for this player', async () => {
  roundCount = 2
  mount()
  const table = await roundsTable()
  await waitFor(() => assert.equal(bodyRows(table).length, 2))
  fireEvent.click(within(bodyRows(table)[1]).getByRole('button', { name: 'View round qt-round-2' }))
  const drawer = await screen.findByRole('dialog', { name: 'QTech Round' })
  await within(drawer).findByText('Book of Riches')
  assert.deepEqual(of('QtechRoundDetail').map((call) => call.variables), [{ playerId: 'player-1', roundId: 'qt-round-2' }])
})

test('Transactions lists every wallet movement, and a round id opens that round', async () => {
  mount()
  await roundsTable()
  fireEvent.click(screen.getByRole('tab', { name: 'Transactions' }))
  const table = await screen.findByRole('table', { name: 'QTech transactions' })
  await waitFor(() => assert.equal(bodyRows(table).length, 3))
  assert.deepEqual(of('QtechGameTransactions')[0].variables, { playerId: 'player-1', dateFrom: null, dateTo: null, pageSize: 20, cursor: null })
  assert.deepEqual(within(table).getAllByRole('columnheader').map((header) => header.textContent), [
    'Time', 'Transaction', 'Type', 'Amount', 'Balance', 'Round', 'Game', 'Provider', 'Client', 'Bet ID', 'Table', 'JP Contribution', 'JP Payout',
  ])
  const bet = within(bodyRows(table)[0])
  bet.getByText('qt-txn-1'); bet.getByText('Bet'); bet.getByText('-INR 100.00'); bet.getByText('INR 900.00'); bet.getByText('bet-1')
  const payout = within(bodyRows(table)[1])
  payout.getByText('Payout'); payout.getByText('+INR 150.00')
  assert.ok(screen.getByText('3 transactions'))

  fireEvent.click(payout.getByRole('button', { name: 'qt-round-2' }))
  const drawer = await screen.findByRole('dialog', { name: 'QTech Round' })
  await within(drawer).findByText('Book of Riches')
  assert.deepEqual(of('QtechRoundDetail').at(-1)?.variables, { playerId: 'player-1', roundId: 'qt-round-2' })
})

test('NGR shows the totals and the window QT read', async () => {
  mount({ playerId: 'player-1', dateRange: 'custom', dateFrom: '2026-11-09', dateTo: '2026-12-08' })
  await roundsTable()
  fireEvent.click(screen.getByRole('tab', { name: 'NGR' }))
  const panel = within(await screen.findByRole('tabpanel', { name: 'NGR' }))
  const value = (label: string) => (panel.getByText(label).nextElementSibling as HTMLElement).textContent
  // While QT is read the cards hold their place with a placeholder, so wait for the figure itself.
  await waitFor(() => assert.equal(value('Total Bet'), 'INR 1200.00'))
  assert.equal(value('Total Payout'), 'INR 900.00')
  assert.equal(value('Net Gaming Revenue'), 'INR 300.00')
  assert.equal(value('Rounds'), '12')
  assert.equal(value('Games'), '3')
  assert.deepEqual(of('QtechPlayerNgr')[0].variables, { playerId: 'player-1', dateFrom: '2026-11-09', dateTo: '2026-12-08' })
  assert.ok(screen.getByText('09 Nov 2026, 00:00 to 08 Dec 2026, 23:59'))
})

test('NGR with no play in the window says so instead of showing zeros as a result', async () => {
  ngr = qtechNgrData({ hasActivity: false, totalGames: 0, totalRounds: 0, totalBet: 0, totalPayout: 0, totalNgr: 0, currency: null })
  mount()
  await roundsTable()
  fireEvent.click(screen.getByRole('tab', { name: 'NGR' }))
  await screen.findByText('QTech holds no play for this player in this period')
})

test('a failed read shows QT\'s reason, and Retry reads again', async () => {
  failWith = 'QTech is not available right now. Try again in a moment.'
  mount()
  await screen.findByText('QTech is not available right now. Try again in a moment.')
  failWith = null
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry' })) })
  const table = await roundsTable()
  await waitFor(() => assert.equal(bodyRows(table).length, 20))
  assert.equal(of('QtechGameRounds').length, 2)
})

test('a server without QT keys shows one set-up notice and no table', async () => {
  failWith = 'QTech is not configured on this server'
  mount()
  await screen.findByText('QTech is not set up on this server')
  assert.equal(screen.queryByRole('table'), null)
  assert.equal(screen.queryByRole('button', { name: 'Retry' }), null)
  assert.equal((screen.getByRole('button', { name: 'Open QTech history page' }) as HTMLButtonElement).disabled, true)
})

test('the history page opens in a new tab that cannot reach this window', async () => {
  const tab = { opener: {} as unknown, closed: false, location: { replace: vi.fn() }, close: vi.fn() }
  const open = vi.spyOn(window, 'open').mockImplementation(() => tab as unknown as Window)
  mount()
  await roundsTable()
  assert.equal(of('QtechPlayerServiceUrl').length, 0, 'the link is short-lived, so it is asked for on the click')
  fireEvent.click(screen.getByRole('button', { name: 'Open QTech history page' }))
  assert.deepEqual(open.mock.calls, [['about:blank', '_blank']])
  assert.equal(tab.opener, null)
  await waitFor(() => assert.deepEqual(tab.location.replace.mock.calls, [['https://history.qt.example.com/player?token=abc']]))
  assert.deepEqual(of('QtechPlayerServiceUrl')[0].variables, { playerId: 'player-1' })
  assert.equal(tab.close.mock.calls.length, 0)
  assert.equal(feedback.toast.mock.calls.length, 0)
})

test('a history page QT does not hand over closes the blank tab and says why', async () => {
  const tab = { opener: {} as unknown, closed: false, location: { replace: vi.fn() }, close: vi.fn() }
  vi.spyOn(window, 'open').mockImplementation(() => tab as unknown as Window)
  serviceUrl = null
  mount()
  await roundsTable()
  fireEvent.click(screen.getByRole('button', { name: 'Open QTech history page' }))
  await waitFor(() => assert.equal(feedback.toast.mock.calls.length, 1))
  assert.equal(feedback.toast.mock.calls[0][0].message, 'QTech did not answer in time. Try again.')
  assert.equal(feedback.toast.mock.calls[0][0].tone, 'error')
  assert.equal(tab.close.mock.calls.length, 1)
  assert.equal(tab.location.replace.mock.calls.length, 0)
})

test('a link that is not a web address is never opened', async () => {
  const tab = { opener: {} as unknown, closed: false, location: { replace: vi.fn() }, close: vi.fn() }
  vi.spyOn(window, 'open').mockImplementation(() => tab as unknown as Window)
  serviceUrl = 'javascript:alert(1)'
  mount()
  await roundsTable()
  fireEvent.click(screen.getByRole('button', { name: 'Open QTech history page' }))
  await waitFor(() => assert.equal(feedback.toast.mock.calls.length, 1))
  assert.equal(tab.location.replace.mock.calls.length, 0)
  assert.equal(tab.close.mock.calls.length, 1)
})
