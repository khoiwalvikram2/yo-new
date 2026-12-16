/**
 * The Bet list table card: the columns an operator scans (the set the rows choose: sports, casino, matka or
 * mixed), the details drawer a row opens with the rest of the bet, the GM-Ag Round detail mutation
 * (MockedProvider) with its new-tab open and its three failure toasts, the head the card is given (no title,
 * count or export of its own: the toolbar has them) and the loading, empty and error states.
 */
import { afterEach, beforeEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { MockedProvider, MockLink, type MockedResponse } from '@apollo/client/testing'
import { ApolloLink, Observable } from '@apollo/client'
import type { ComponentProps } from 'react'
import { GMAG_ROUND_DETAIL } from '@/lib/graphql/casino'
import { QTECH_ROUND_DETAIL } from '@/lib/graphql/qtech'
import { qtechRoundDetailData } from '@/modules/qtech/qtechTestData'
import { useAuthStore } from '@/shared/core/authStore'
import { useModuleAccessStore } from '@/shared/core/moduleAccessStore'
import type { CasinoBetItem, MatkaBetItem, SportsBetItem } from '../betListModel'
import { BetListTable } from './BetListTable'

const feedback = vi.hoisted(() => ({ toast: vi.fn() }))

vi.mock('@/shared/core/CurrencyContext', () => ({
  useCurrency: () => ({
    formatAmount: (amount: number, currency = 'INR') => `${currency} ${amount.toFixed(2)}`,
  }),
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

vi.mock('@/ui/components/toast', () => ({ toast: feedback.toast }))

function sports(id: string, overrides: Partial<SportsBetItem> = {}): SportsBetItem {
  return {
    __typename: 'SportsBet',
    id,
    userId: 'u1',
    userName: 'rk_sharma88',
    userPhone: '9876543210',
    sportName: 'Cricket',
    leagueName: 'ICC',
    eventName: 'Ind vs Aus',
    marketName: 'Match Odds',
    selectionName: 'India',
    side: 'lay',
    stake: 25000,
    price: 1.9,
    oddsSize: 120.4,
    liability: 21500,
    pl: -25000,
    result: null,
    eventResult: 'Australia won',
    status: 'lost',
    currency: 'INR',
    createdAt: '2026-10-07T05:00:00.000Z',
    walletType: 'referral_bonus',
    ipAddress: '10.1.2.3',
    deviceInfo: 'Android 14',
    location: null,
    country: 'IN',
    campaign: {
      id: 'cmp1',
      name: 'Weekend Boost',
      type: 'deposit',
      distributionType: 'instant_cash',
      wageringReq: 5,
      amount: 500,
      validFrom: '2026-10-01T00:00:00.000Z',
    },
    ...overrides,
  }
}

function casino(id: string, overrides: Partial<CasinoBetItem> = {}): CasinoBetItem {
  return {
    __typename: 'CasinoBet',
    id,
    userId: null,
    userName: null,
    userPhone: null,
    gameName: 'Aviator',
    vendorName: 'Spribe',
    tableId: null,
    stake: 5000,
    payout: 12000,
    winAmount: 12000,
    netAmount: 7000,
    status: 'won',
    currency: 'INR',
    createdAt: '2026-10-07T04:00:00.000Z',
    walletType: null,
    sessionId: 'S-1',
    gameRoundId: `R-${id}`,
    transactionId: null,
    settledAt: '2026-10-07T04:05:00.000Z',
    providerCode: 'GMAG',
    campaign: null,
    ...overrides,
  }
}

function matka(id: string, overrides: Partial<MatkaBetItem> = {}): MatkaBetItem {
  return {
    __typename: 'MatkaBet',
    id,
    userId: 'u3',
    userName: 'neha_21',
    userPhone: null,
    marketName: 'Kalyan',
    matkaType: null,
    marketSession: 'close',
    bidType: null,
    betNumbers: null,
    betAmount: 100,
    payoutMultiplier: null,
    potentialWin: null,
    actualWin: 900,
    result: '47',
    status: 'won',
    currency: 'INR',
    createdAt: '2026-10-07T03:00:00.000Z',
    walletType: 'bonus',
    campaign: null,
    ...overrides,
  }
}

type HeldRound = { release?: () => void }
function renderTable(props: Partial<ComponentProps<typeof BetListTable>> = {}, mocks: MockedResponse[] = [], held?: HeldRound) {
  const handlers = { onRetry: vi.fn() }
  const link = held ? ApolloLink.from([new ApolloLink((operation, forward) => new Observable((observer) => {
    let cancel: (() => void) | undefined
    held.release = () => {
      const subscription = forward(operation).subscribe(observer)
      cancel = () => subscription.unsubscribe()
    }
    return () => { held.release = undefined; cancel?.() }
  })), new MockLink(mocks)]) : undefined
  render(
    <MockedProvider mocks={mocks} link={link}>
      <MemoryRouter>
        <BetListTable items={[]} loading={false} {...handlers} {...props} />
      </MemoryRouter>
    </MockedProvider>,
  )
  return handlers
}

function headers() {
  return within(screen.getByRole('table', { name: 'Bets' }))
    .getAllByRole('columnheader')
    .map((header) => header.textContent)
}

function rowCells(index: number) {
  const [, ...rows] = within(screen.getByRole('table', { name: 'Bets' })).getAllByRole('row')
  return within(rows[index]).getAllByRole('cell')
}

function roundMock(id: string, result: MockedResponse['result'] | undefined, extra: Partial<MockedResponse> = {}): MockedResponse {
  return {
    request: {
      query: GMAG_ROUND_DETAIL,
      variables: { roundId: `R-${id}`, endTime: '2026-10-07T04:05:00.000Z', providerCode: 'GMAG' },
    },
    result,
    ...extra,
  }
}

beforeEach(() => {
  feedback.toast.mockReset()
  useAuthStore.setState({ permissions: [], agent: undefined })
})

afterEach(() => {
  vi.restoreAllMocks()
  useModuleAccessStore.getState().setModulesOff([])
})

describe('BetListTable', () => {
  test('a sports-only page keeps the columns an operator scans, one primary and one secondary line a cell', () => {
    renderTable({ items: [sports('1')] })

    assert.deepEqual(headers(), ['Placed', 'Player', 'Event', 'Selection', 'Stake', 'Odds', 'P/L', 'Status', 'Actions'])
    const text = rowCells(0).map((cell) => cell.textContent)
    assert.deepEqual(text.slice(0, 8), [
      '07 Oct 2610:30:00', 'rk_sharma889876543210', 'Ind vs AusMatch Odds', 'IndiaLay',
      'INR 25000.00', '120 / 1.90', 'INR -25000.00', 'Lost',
    ])
    assert.equal(within(rowCells(0)[2]).getByTitle('Cricket › ICC › Ind vs Aus').tagName, 'SPAN')
  })

  test('the player cell holds the name, linked to the profile, and the phone on the line under it', () => {
    renderTable({ items: [sports('1'), sports('2', { userId: null, userPhone: null })] })

    const player = rowCells(0)[1]
    assert.equal(within(player).getByRole('link', { name: 'rk_sharma88' }).getAttribute('href'), '/players/profile/u1')
    assert.ok(within(player).getByText('9876543210'))
    assert.equal(within(rowCells(1)[1]).queryByRole('link') === null, true, 'no profile link without a user id')
    assert.equal(rowCells(1)[1].textContent, 'rk_sharma88', 'no phone line without a phone')
  })

  test('a casino-only page: game and vendor, stake, P/L and status', () => {
    renderTable({ items: [casino('1'), casino('2', { status: 'cancelled', settledAt: null, sessionId: null, gameRoundId: null })] })

    assert.deepEqual(headers(), ['Placed', 'Player', 'Game', 'Stake', 'P/L', 'Status', 'Actions'])
    assert.deepEqual(rowCells(0).map((cell) => cell.textContent).slice(1, 6), [
      '—', 'AviatorSpribe', 'INR 5000.00', '+INR 7000.00', 'Won',
    ])
    assert.equal(rowCells(1)[5].textContent, 'Cancelled')
  })

  test('a matka-only page: market with type and session, numbers with bid type, P/L from the win', () => {
    renderTable({
      items: [
        matka('1', { matkaType: 'single', bidType: 'jodi', betNumbers: '47', payoutMultiplier: 9 }),
        matka('2', { status: 'cancelled', result: null, actualWin: null }),
      ],
    })

    assert.deepEqual(headers(), ['Placed', 'Player', 'Matka', 'Numbers', 'Stake', 'Multiplier', 'P/L', 'Status', 'Actions'])
    assert.deepEqual(rowCells(0).map((cell) => cell.textContent).slice(2, 8), [
      'KalyanSingle · Close', '47Jodi', 'INR 100.00', '9.0x', '+INR 800.00', 'Won',
    ])
    const cancelled = rowCells(1).map((cell) => cell.textContent)
    assert.deepEqual([cancelled[2], cancelled[3], cancelled[6], cancelled[7]], ['KalyanClose', '—', 'INR 0.00', 'Cancelled'])
  })

  test('a mixed page uses the shared columns; the domain leads the event cell\'s second line', () => {
    renderTable({ items: [sports('1'), casino('2'), matka('3', { betNumbers: '47', bidType: 'jodi' })] })

    assert.deepEqual(headers(), ['Placed', 'Player', 'Event / game', 'Selection', 'Stake', 'Odds', 'P/L', 'Status', 'Actions'])
    assert.deepEqual(rowCells(0).map((cell) => cell.textContent).slice(2, 6), [
      'Ind vs AusSports · Match Odds', 'IndiaLay', 'INR 25000.00', '120/1.90',
    ])
    assert.deepEqual(rowCells(1).map((cell) => cell.textContent).slice(2, 6), ['AviatorCasino · Spribe', '—', 'INR 5000.00', '—'])
    assert.deepEqual(rowCells(2).map((cell) => cell.textContent).slice(2, 4), ['KalyanMatka · Close', '47Jodi'])
  })

  test('a row opens its details drawer: the full path, every figure, the device and the campaign', async () => {
    renderTable({ items: [sports('1')] })

    fireEvent.click(rowCells(0)[4])
    const drawer = await screen.findByRole('dialog', { name: 'Bet details' })
    const terms = within(drawer).getAllByRole('term').map((term) => term.textContent)
    const values = within(drawer).getAllByRole('definition').map((value) => value.textContent)
    const detail = Object.fromEntries(terms.map((term, index) => [term, values[index]]))
    assert.equal(detail.Domain, 'Sports')
    assert.equal(detail.Event, 'Cricket › ICC › Ind vs Aus')
    assert.equal(detail.Market, 'Match Odds')
    assert.equal(detail.Side, 'Lay')
    assert.equal(detail.Liability, 'INR 21500.00')
    assert.equal(detail.Result, 'Australia wonLost')
    assert.equal(detail.Wallet, 'Referral')
    assert.equal(detail.IP, '10.1.2.3')
    assert.equal(detail.Device, 'Android 14')
    assert.equal(detail['Payout type'], 'Instant cash')
    assert.equal(detail['Valid from'], '01 Oct 2026')
    assert.ok(within(drawer).getByRole('link', { name: 'rk_sharma88' }))
  })

  test('the drawer drops the wallet and campaign with their modules (owner 2026-12-10)', async () => {
    useModuleAccessStore.getState().setModulesOff(['bonuses', 'referrals'])
    renderTable({ items: [sports('1')] })
    fireEvent.click(rowCells(0)[4])
    const drawer = await screen.findByRole('dialog', { name: 'Bet details' })
    const terms = within(drawer).getAllByRole('term').map((term) => term.textContent)
    assert.equal(terms.includes('Wallet'), false)
    assert.equal(terms.includes('Valid from'), false, 'no campaign section')
    assert.ok(terms.includes('IP'), 'the device stays')
  })

  test('the row\'s one icon opens the drawer too; a casino bet lists payout, win and the round', async () => {
    renderTable({ items: [casino('1')] })

    fireEvent.click(within(rowCells(0)[6]).getByRole('button', { name: 'View bet 1' }))
    const drawer = await screen.findByRole('dialog', { name: 'Bet details' })
    const terms = within(drawer).getAllByRole('term').map((term) => term.textContent)
    for (const term of ['Vendor', 'Table', 'Payout', 'Win amount', 'Session', 'Round']) assert.ok(terms.includes(term), term)
    assert.ok(within(drawer).getByRole('button', { name: 'Round detail' }))
  })

  test('Round detail sends the settled round and opens the URL in a new tab, busy while it opens', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    const held: HeldRound = {}
    renderTable(
      { items: [casino('1')] },
      [roundMock('1', { data: { gmagRoundDetail: { __typename: 'GmagRoundDetail', url: 'https://gm.example.test/r/1' } } })],
      held,
    )

    fireEvent.click(rowCells(0)[3])
    const button = within(await screen.findByRole('dialog', { name: 'Bet details' })).getByRole('button', { name: 'Round detail' })
    fireEvent.click(button)
    await waitFor(() => assert.equal(button.getAttribute('aria-busy'), 'true'))
    assert.equal(open.mock.calls.length, 0)
    assert.ok(held.release)
    held.release()

    await waitFor(() => assert.deepEqual(open.mock.calls, [['https://gm.example.test/r/1', '_blank', 'noopener,noreferrer']]))
    assert.equal(feedback.toast.mock.calls.length, 0)
  })

  test('Round detail reports a refusal, a missing URL and a network failure as Round Detail toasts', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    renderTable(
      { items: [casino('1'), casino('2'), casino('3')] },
      [
        roundMock('1', { errors: [{ message: 'Round not found' }] as never }),
        roundMock('2', { data: { gmagRoundDetail: { __typename: 'GmagRoundDetail', url: null } } }),
        roundMock('3', undefined, { error: new Error('Provider timeout') }),
      ],
    )

    for (const [row, message] of [[0, 'Round not found'], [1, 'No URL returned.'], [2, 'Provider timeout']] as const) {
      fireEvent.click(rowCells(row)[3])
      const drawer = await screen.findByRole('dialog', { name: 'Bet details' })
      fireEvent.click(within(drawer).getByRole('button', { name: 'Round detail' }))
      await waitFor(() => assert.deepEqual(feedback.toast.mock.calls.at(-1)?.[0], {
        title: 'Round detail',
        message,
        tone: 'error',
        duration: 4500,
      }))
      fireEvent.keyDown(drawer, { key: 'Escape' })
      await waitFor(() => assert.equal(screen.queryByRole('dialog', { name: 'Bet details' }) === null, true))
    }
    assert.equal(open.mock.calls.length, 0)
  })

  test('the card carries the head it is given and no title of its own (the toolbar names the page)', () => {
    renderTable({ items: [matka('1')], head: <div role="search" aria-label="Bet filters" /> })
    assert.equal(screen.queryByRole('heading', { level: 2 }) === null, true)
    assert.equal(screen.queryByText('1 bet') === null, true)
    assert.ok(screen.getByRole('search', { name: 'Bet filters' }))
    assert.equal(screen.queryByRole('button', { name: 'Export Excel' }) === null, true, 'export is in the toolbar menu')
  })

  test('a refetch keeps the rows and marks the table busy', () => {
    renderTable({ items: [matka('1')], loading: true })
    assert.equal(screen.getByRole('table', { name: 'Bets' }).getAttribute('aria-busy'), 'true')
    assert.equal(rowCells(0)[1].textContent, 'neha_21')
  })

  test('the first load shows the loading state under the mixed headers', () => {
    renderTable({ loading: true })
    assert.ok(screen.getByText('Loading Bets'))
    assert.equal(headers()[2], 'Event / game')
  })

  test('an empty page says no bets were found in one line', () => {
    renderTable()
    assert.ok(screen.getByText('No bets found'))
  })

  test('a failed page shows the error under the headers and Retry asks again', () => {
    const { onRetry } = renderTable({ error: 'Bets service unavailable' })
    const table = screen.getByRole('table', { name: 'Bets' })
    assert.ok(within(table).getByText('Bets service unavailable'))
    fireEvent.click(within(table).getByRole('button', { name: 'Retry' }))
    assert.equal(onRetry.mock.calls.length, 1)
  })

  describe('QTech detail', () => {
    const qtBet = (id: string, overrides: Partial<CasinoBetItem> = {}) =>
      casino(id, { userId: 'u7', userName: 'qt_player', providerKey: 'qtechcasino', providerCode: null, ...overrides })
    const openDrawer = async (row: number) => {
      fireEvent.click(rowCells(row)[3])
      return screen.findByRole('dialog', { name: 'Bet details' })
    }
    const closeDrawer = async (drawer: HTMLElement) => {
      fireEvent.keyDown(drawer, { key: 'Escape' })
      await waitFor(() => assert.equal(screen.queryByRole('dialog', { name: 'Bet details' }) === null, true))
    }

    test('a QTech bet\'s drawer offers it and it opens the round drawer for that player; other providers do not', async () => {
      useAuthStore.setState({ permissions: [{ domain: 'casino.bets', actions: ['view'] }], agent: undefined })
      renderTable(
        { items: [qtBet('q1'), casino('g1', { userId: 'u8', providerKey: 'gmag' })], total: 2 },
        [{
          request: { query: QTECH_ROUND_DETAIL, variables: { playerId: 'u7', roundId: 'R-q1' } },
          result: { data: { qtechRoundDetail: qtechRoundDetailData({ roundId: 'R-q1' }) } },
        }],
      )

      const other = await openDrawer(1)
      assert.equal(within(other).queryByRole('button', { name: 'QTech detail' }), null)
      assert.ok(within(other).getByRole('button', { name: 'Round detail' }), 'the GM-Ag link is unchanged')
      await closeDrawer(other)

      const drawer = await openDrawer(0)
      assert.equal(within(drawer).queryByRole('button', { name: 'Round detail' }), null, 'GM-Ag Round detail needs its own provider code')
      fireEvent.click(within(drawer).getByRole('button', { name: 'QTech detail' }))
      const round = await screen.findByRole('dialog', { name: 'QTech round' })
      await within(round).findByText('Book of Riches')
      assert.ok(within(round).getByText('+INR 50.00'))
    })

    test('it also shows from the mixed list', async () => {
      useAuthStore.setState({ permissions: [{ domain: 'all', actions: ['*'] }], agent: undefined })
      renderTable({ items: [sports('1'), qtBet('q1')], total: 2 })
      const drawer = await openDrawer(1)
      assert.equal(within(drawer).getAllByRole('button', { name: 'QTech detail' }).length, 1)
    })

    test('a QTech bet without a round id or without a player gets no link', async () => {
      useAuthStore.setState({ permissions: [{ domain: 'casino.bets', actions: ['view'] }], agent: undefined })
      renderTable({ items: [qtBet('q1', { gameRoundId: null }), qtBet('q2', { userId: null })], total: 2 })
      for (const row of [0, 1]) {
        const drawer = await openDrawer(row)
        assert.equal(within(drawer).queryByRole('button', { name: 'QTech detail' }), null)
        await closeDrawer(drawer)
      }
    })

    test('a caller without casino.bets:view gets no link', async () => {
      useAuthStore.setState({ permissions: [{ domain: 'sports.bets', actions: ['view'] }], agent: undefined })
      renderTable({ items: [qtBet('q1')], total: 1 })
      const drawer = await openDrawer(0)
      assert.equal(within(drawer).queryByRole('button', { name: 'QTech detail' }), null)
    })
  })
})
