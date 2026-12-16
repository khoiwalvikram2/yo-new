/**
 * "Resolve in GW" in the QTech round drawer (owner 2026-12-14): the Super Admin settles a round QT left open
 * with its total payout, or voids it. Nobody else sees it or makes the server ask for it.
 */
import assert from 'node:assert/strict'
import { beforeEach, describe, test, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ApolloLink, InMemoryCache, Observable } from '@apollo/client'
import { MockedProvider } from '@apollo/client/testing'
import { ConfirmHost } from '@/ui/components/ConfirmHost'
import { qtechRoundDetailData as round } from './qtechTestData'
import { QtechRoundDrawer } from './QtechRoundDrawer'

const auth = vi.hoisted(() => ({
  state: { permissions: [{ domain: 'all', actions: ['*'] }], agent: undefined } as {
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

type GwRound = Record<string, unknown>

function gwRound(over: Partial<GwRound> = {}): GwRound {
  return {
    __typename: 'QtechGwRound',
    roundId: 'qt-round-1',
    currency: 'INR',
    openBets: [{ __typename: 'QtechGwRoundBet', id: 'bet-1', stake: 100, interimPaid: 0, walletType: 'cash', placedAt: '2026-12-08T06:00:00.000Z' }],
    totalStake: 100,
    interimPaid: 0,
    closedBets: 0,
    block: null,
    adminResolution: null,
    ...over,
  }
}

let calls: Array<{ operation: string | undefined; variables: Record<string, unknown> }>
let gw: GwRound
let resolveAnswer: { error: string } | null

function mount() {
  const local = calls
  const link = new ApolloLink((operation) => new Observable((observer) => {
    local.push({ operation: operation.operationName, variables: structuredClone(operation.variables) })
    const name = operation.operationName
    void Promise.resolve().then(() => {
      if (name === 'QtechRoundDetail') observer.next({ data: { qtechRoundDetail: round() } })
      else if (name === 'QtechGwRound') observer.next({ data: { qtechGwRound: gw } })
      else if (name === 'ResolveQtechRound') {
        if (resolveAnswer) observer.next({ errors: [{ message: resolveAnswer.error }] })
        else observer.next({ data: { resolveQtechRound: { __typename: 'QtechResolveResult', roundId: 'qt-round-1', action: 'SETTLE', status: 'won', betCount: 1, credited: 150, net: 50 } } })
      }
      observer.complete()
    })
  }))
  return render(
    <MockedProvider cache={new InMemoryCache()} link={link}>
      <>
        <QtechRoundDrawer open onOpenChange={() => {}} playerId="42" roundId="qt-round-1" />
        <ConfirmHost />
      </>
    </MockedProvider>,
  )
}

const panel = async () => within(await screen.findByRole('region', { name: 'Resolve in GW' }))

beforeEach(() => {
  calls = []
  gw = gwRound()
  resolveAnswer = null
  auth.state.permissions = [{ domain: 'all', actions: ['*'] }]
  auth.state.agent = undefined
})

describe('QtechResolvePanel', () => {
  test('a whitelabel admin who may read QTech never sees the panel, and GW is not asked', async () => {
    auth.state.permissions = [{ domain: 'casino.bets', actions: ['view'] }]
    mount()
    await screen.findByRole('region', { name: 'Money' })
    assert.equal(screen.queryByRole('region', { name: 'Resolve in GW' }), null, 'no panel')
    assert.equal(calls.some((c) => c.operation === 'QtechGwRound'), false, 'GW round not asked')
  })

  test("the Super Admin settles an open round with QTech's figure and a reason", async () => {
    mount()
    const p = await panel()
    assert.ok(p.getByText('INR 100.00'), 'open stake shown')
    fireEvent.click(p.getByRole('button', { name: "Use QTech's figure" }))
    await waitFor(() => assert.ok(p.queryByText('INR 150.00'), 'credited now = QT payout 150'))
    assert.equal(p.getByRole('button', { name: 'Settle round' }).hasAttribute('disabled'), true, 'no reason yet')
    fireEvent.change(p.getByLabelText('Reason'), { target: { value: 'QT round completed, payout 150' } })
    fireEvent.click(p.getByRole('button', { name: 'Settle round' }))

    const dialog = await screen.findByRole('alertdialog')
    assert.match(dialog.textContent ?? '', /INR 150\.00 goes into the player's cash now/)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Settle round' }))

    await waitFor(() => assert.equal(calls.some((c) => c.operation === 'ResolveQtechRound'), true, 'mutation sent'))
    const sent = calls.find((c) => c.operation === 'ResolveQtechRound')!
    assert.deepEqual(sent.variables, {
      input: { playerId: '42', roundId: 'qt-round-1', action: 'SETTLE', payout: 150, reason: 'QT round completed, payout 150' },
    })
  })

  test("a refusal from the server stays in the dialog", async () => {
    resolveAnswer = { error: 'This round has no open bet in GW: it is already settled or voided.' }
    mount()
    const p = await panel()
    fireEvent.click(p.getByRole('button', { name: 'Void' }))
    fireEvent.change(p.getByLabelText('Reason'), { target: { value: 'QT cancelled it' } })
    fireEvent.click(p.getByRole('button', { name: 'Void round' }))
    const dialog = await screen.findByRole('alertdialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Void round' }))
    await waitFor(() => assert.match(screen.getByRole('alertdialog').textContent ?? '', /already settled or voided/))
  })

  test('a round too young to resolve says why and offers no action', async () => {
    gw = gwRound({ block: 'Wait until the round is 30 minutes old: QT may still send its result.' })
    mount()
    const p = await panel()
    assert.ok(p.getByText(/30 minutes old/))
    assert.equal(p.queryByRole('button', { name: 'Settle round' }), null)
  })

  test('a round QTech already paid part of cannot be voided', async () => {
    gw = gwRound({ interimPaid: 40, openBets: [{ __typename: 'QtechGwRoundBet', id: 'bet-1', stake: 100, interimPaid: 40, walletType: 'cash', placedAt: '2026-12-08T06:00:00.000Z' }] })
    mount()
    const p = await panel()
    assert.ok(p.getByText('Already paid by QTech'))
    fireEvent.click(p.getByRole('button', { name: 'Void' }))
    fireEvent.change(p.getByLabelText('Reason'), { target: { value: 'try void' } })
    assert.equal(p.getByRole('button', { name: 'Void round' }).hasAttribute('disabled'), true)
  })

  test('a round settled by hand reads as such; a round with nothing open shows no panel', async () => {
    gw = gwRound({ openBets: [], totalStake: 0, closedBets: 1, adminResolution: { __typename: 'QtechAdminResolution', action: 'SETTLE', payout: 150, credit: 150, reason: 'QT payout', actorId: 'sa-1', at: '2026-12-08T07:00:00.000Z' } })
    const first = mount()
    const p = await panel()
    assert.ok(p.getByText('Settled by hand with a total payout of INR 150.00'))
    first.unmount()

    gw = gwRound({ openBets: [], totalStake: 0, closedBets: 1 })
    calls = []
    mount()
    await screen.findByRole('region', { name: 'Money' })
    await waitFor(() => assert.equal(calls.some((c) => c.operation === 'QtechGwRound'), true))
    await new Promise((r) => setTimeout(r, 20))
    assert.equal(screen.queryByRole('region', { name: 'Resolve in GW' }), null)
  })
})
