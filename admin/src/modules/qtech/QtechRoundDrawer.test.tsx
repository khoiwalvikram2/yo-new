/**
 * The QTech round drawer: what it asks the server for, the five sections it shows from QT's record of the
 * round, and its waiting, missing, failed and not-set-up states. Also the "QTech Detail" link that opens it.
 */
import assert from 'node:assert/strict'
import { beforeEach, describe, test, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ApolloLink, InMemoryCache, Observable } from '@apollo/client'
import { MockedProvider } from '@apollo/client/testing'
import type { ReactNode } from 'react'
import { qtechRoundDetailData as round } from './qtechTestData'
import { QtechRoundDrawer } from './QtechRoundDrawer'
import { QtechDetailLink, QtechRoundHost } from './QtechRoundLink'

const auth = vi.hoisted(() => ({
  state: { permissions: [{ domain: 'casino.bets', actions: ['view'] }], agent: undefined } as {
    permissions: { domain: string; actions: string[] }[]
    agent: { allowedDomains: string[] } | undefined
  },
}))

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

let calls: Array<{ operation: string | undefined; variables: Record<string, unknown> }>
/** What the next answer is: a round, null (QT has no such round for this player) or an error message. */
let answer: { round: ReturnType<typeof round> | null } | { error: string }
/** When set, the server holds its answer until this resolves, so the waiting state can be looked at. */
let gate: Promise<void> | null

function mount(ui: ReactNode) {
  const local = calls
  const link = new ApolloLink((operation) => new Observable((observer) => {
    local.push({ operation: operation.operationName, variables: structuredClone(operation.variables) })
    const now = answer
    void (gate ?? Promise.resolve()).then(() => {
      if ('error' in now) observer.next({ errors: [{ message: now.error }] })
      else observer.next({ data: { qtechRoundDetail: now.round } })
      observer.complete()
    })
  }))
  return render(<MockedProvider cache={new InMemoryCache()} link={link}>{ui}</MockedProvider>)
}

beforeEach(() => {
  calls = []
  answer = { round: round() }
  gate = null
  auth.state.permissions = [{ domain: 'casino.bets', actions: ['view'] }]
  auth.state.agent = undefined
})

describe('QtechRoundDrawer', () => {
  test('a closed drawer asks for nothing', async () => {
    mount(<QtechRoundDrawer open={false} onOpenChange={() => {}} playerId="42" roundId="qt-round-1" />)
    await act(async () => { await Promise.resolve() })
    assert.equal(calls.length, 0)
    assert.equal(screen.queryByRole('dialog'), null)
  })

  test("it reads the round for the player it was opened for", async () => {
    let release = () => {}
    gate = new Promise<void>((resolve) => { release = resolve })
    mount(<QtechRoundDrawer open onOpenChange={() => {}} playerId="42" roundId="qt-round-1" />)
    const drawer = await screen.findByRole('dialog', { name: 'QTech Round' })
    assert.equal(within(drawer).getByRole('status').textContent, 'Loading QTech round')
    await act(async () => { release() })
    await within(drawer).findByText('Book of Riches')
    assert.equal(within(drawer).queryByText('Loading QTech round'), null)
    assert.deepEqual(calls, [{ operation: 'QtechRoundDetail', variables: { playerId: '42', roundId: 'qt-round-1' } }])
  })

  test('the round, the game and the money each have their section', async () => {
    mount(<QtechRoundDrawer open onOpenChange={() => {}} playerId="42" roundId="qt-round-1" />)
    const drawer = await screen.findByRole('dialog', { name: 'QTech Round' })
    await within(drawer).findByText('Book of Riches')

    const section = (name: string) => within(drawer).getByRole('region', { name })
    const roundSection = section('Round')
    assert.ok(within(roundSection).getAllByText('qt-round-1').length > 0)
    within(roundSection).getByText('Completed')
    within(roundSection).getByText('prov-778')
    within(roundSection).getByText('client-9')
    within(roundSection).getByText('08 Dec 2026, 11:30:00')
    within(roundSection).getByText('08 Dec 2026, 11:30:05')
    within(roundSection).getByText('Mobile')

    const game = section('Game')
    within(game).getByText('Book of Riches')
    within(game).getByText('OGS-1429uncharted')
    within(game).getByText('OGS')
    within(game).getByText('Casino / Slot / 5reel')

    const money = section('Money')
    within(money).getByText('INR 100.00')
    within(money).getByText('INR 150.00')
    within(money).getByText('+INR 50.00')
    within(money).getByText('INR 0.50')
  })

  test('the result links open in a new tab without handing over the opener', async () => {
    mount(<QtechRoundDrawer open onOpenChange={() => {}} playerId="42" roundId="qt-round-1" />)
    const result = await screen.findByRole('region', { name: 'Result' })
    const page = within(result).getByRole('link', { name: 'Open result page' }) as HTMLAnchorElement
    assert.equal(page.getAttribute('href'), 'https://results.example.com/round/qt-round-1')
    assert.equal(page.target, '_blank')
    assert.equal(page.rel, 'noopener noreferrer')
    const json = within(result).getByRole('link', { name: 'Open result JSON' }) as HTMLAnchorElement
    assert.equal(json.getAttribute('href'), 'https://results.example.com/round/qt-round-1.json')
  })

  test('a round without a result link says so', async () => {
    answer = { round: round({ gameResultUrl: null, gameResultJsonUrl: null }) }
    mount(<QtechRoundDrawer open onOpenChange={() => {}} playerId="42" roundId="qt-round-1" />)
    const result = await screen.findByRole('region', { name: 'Result' })
    within(result).getByText('QTech sent no result link for this round.')
    assert.equal(within(result).queryByRole('link'), null)
  })

  test("the round's transactions are listed, bets as debits and payouts as credits", async () => {
    mount(<QtechRoundDrawer open onOpenChange={() => {}} playerId="42" roundId="qt-round-1" />)
    // A list, not a wide table: every drawer is 360-480px wide, and nothing in it may need a sideways scroll.
    const list = await screen.findByRole('list', { name: 'Round transactions' })
    const items = within(list).getAllByRole('listitem')
    assert.equal(items.length, 2)
    const bet = within(items[0])
    bet.getByText('Bet'); bet.getByText('-INR 100.00'); bet.getByText('Completed')
    bet.getByText('08 Dec 2026, 11:30:00'); bet.getByText('txn-bet'); bet.getByText('bet-1')
    bet.getByText('JP contribution'); bet.getByText('INR 0.50')
    const payout = within(items[1])
    payout.getByText('Payout'); payout.getByText('+INR 150.00'); payout.getByText('txn-pay')
    assert.equal(payout.queryByText('JP contribution'), null, 'a jackpot figure of zero is left out')
    assert.equal(screen.queryByRole('table'), null)
  })

  test('a round with no transactions says so', async () => {
    answer = { round: round({ transactions: [] }) }
    mount(<QtechRoundDrawer open onOpenChange={() => {}} playerId="42" roundId="qt-round-1" />)
    const section = await screen.findByRole('region', { name: 'Transactions' })
    within(section).getByText('QTech lists no transactions for this round.')
    assert.equal(within(section).queryByRole('list'), null)
  })

  test('a round QT does not hold for this player is said plainly', async () => {
    answer = { round: null }
    mount(<QtechRoundDrawer open onOpenChange={() => {}} playerId="42" roundId="qt-round-1" />)
    const drawer = await screen.findByRole('dialog', { name: 'QTech Round' })
    await within(drawer).findByText('QTech has no record of this round')
    assert.equal(within(drawer).queryByRole('region', { name: 'Money' }), null)
  })

  test('a failed read shows the reason, and Retry reads again', async () => {
    answer = { error: 'QTech did not answer in time. Try again.' }
    mount(<QtechRoundDrawer open onOpenChange={() => {}} playerId="42" roundId="qt-round-1" />)
    const drawer = await screen.findByRole('dialog', { name: 'QTech Round' })
    await within(drawer).findByText('QTech did not answer in time. Try again.')
    answer = { round: round() }
    await act(async () => { fireEvent.click(within(drawer).getByRole('button', { name: 'Retry' })) })
    await within(drawer).findByText('Book of Riches')
    assert.equal(calls.length, 2)
  })

  test('a server without QT keys shows a set-up notice with no Retry', async () => {
    answer = { error: 'QTech is not configured on this server' }
    mount(<QtechRoundDrawer open onOpenChange={() => {}} playerId="42" roundId="qt-round-1" />)
    const drawer = await screen.findByRole('dialog', { name: 'QTech Round' })
    await within(drawer).findByText('QTech is not set up on this server')
    assert.equal(within(drawer).queryByRole('button', { name: 'Retry' }), null)
  })

  test('closing asks the owner to close', async () => {
    const changes: boolean[] = []
    mount(<QtechRoundDrawer open onOpenChange={(next) => changes.push(next)} playerId="42" roundId="qt-round-1" />)
    const drawer = await screen.findByRole('dialog', { name: 'QTech Round' })
    fireEvent.keyDown(drawer, { key: 'Escape' })
    await waitFor(() => assert.deepEqual(changes, [false]))
  })
})

describe('QtechDetailLink', () => {
  const qtBet = { providerKey: 'qtechcasino', gameRoundId: 'qt-round-1' }

  test('a QTech bet offers the link, and it opens the drawer on that round', async () => {
    mount(<QtechRoundHost><QtechDetailLink playerId="42" bet={qtBet} /></QtechRoundHost>)
    assert.equal(calls.length, 0, 'nothing is read before the click')
    fireEvent.click(screen.getByRole('button', { name: 'QTech Detail' }))
    const drawer = await screen.findByRole('dialog', { name: 'QTech Round' })
    await within(drawer).findByText('Book of Riches')
    assert.deepEqual(calls[0].variables, { playerId: '42', roundId: 'qt-round-1' })
  })

  test('a bet of another provider, or one without a round id, gets no link', () => {
    mount(
      <QtechRoundHost>
        <QtechDetailLink playerId="42" bet={{ providerKey: 'gmag', gameRoundId: 'r-1' }} />
        <QtechDetailLink playerId="42" bet={{ providerKey: 'qtechcasino', gameRoundId: null }} />
      </QtechRoundHost>,
    )
    assert.equal(screen.queryByRole('button', { name: 'QTech Detail' }), null)
  })

  test('a row without a player gets no link', () => {
    mount(<QtechRoundHost><QtechDetailLink playerId={null} bet={qtBet} /></QtechRoundHost>)
    assert.equal(screen.queryByRole('button', { name: 'QTech Detail' }), null)
  })

  test('an admin without casino.bets:view gets no link', () => {
    auth.state.permissions = [{ domain: 'players', actions: ['view'] }]
    mount(<QtechRoundHost><QtechDetailLink playerId="42" bet={qtBet} /></QtechRoundHost>)
    assert.equal(screen.queryByRole('button', { name: 'QTech Detail' }), null)
  })

  test('an agent gets it only with casino among its domains', () => {
    auth.state.permissions = []
    auth.state.agent = { allowedDomains: ['sports'] }
    const first = mount(<QtechRoundHost><QtechDetailLink playerId="42" bet={qtBet} /></QtechRoundHost>)
    assert.equal(screen.queryByRole('button', { name: 'QTech Detail' }), null)
    first.unmount()
    auth.state.agent = { allowedDomains: ['sports', 'casino'] }
    mount(<QtechRoundHost><QtechDetailLink playerId="42" bet={qtBet} /></QtechRoundHost>)
    assert.ok(screen.getByRole('button', { name: 'QTech Detail' }))
  })

  test('outside a host the link is not drawn, since nothing could open', () => {
    mount(<QtechDetailLink playerId="42" bet={qtBet} />)
    assert.equal(screen.queryByRole('button', { name: 'QTech Detail' }), null)
  })

  test('closing the drawer and opening another round reads that round', async () => {
    mount(
      <QtechRoundHost>
        <QtechDetailLink playerId="42" bet={qtBet} />
        <QtechDetailLink playerId="43" bet={{ providerKey: 'qtechcasino', gameRoundId: 'qt-round-2' }} />
      </QtechRoundHost>,
    )
    const [first, second] = screen.getAllByRole('button', { name: 'QTech Detail' })
    fireEvent.click(first)
    const drawer = await screen.findByRole('dialog', { name: 'QTech Round' })
    await within(drawer).findByText('Book of Riches')
    fireEvent.keyDown(drawer, { key: 'Escape' })
    await waitFor(() => assert.equal(Boolean(screen.queryByRole('dialog', { name: 'QTech Round' })), false))
    answer = { round: round({ roundId: 'qt-round-2', gameName: 'Second Game' }) }
    fireEvent.click(second)
    await within(await screen.findByRole('dialog', { name: 'QTech Round' })).findByText('Second Game')
    assert.deepEqual(calls.at(-1)?.variables, { playerId: '43', roundId: 'qt-round-2' })
  })
})
