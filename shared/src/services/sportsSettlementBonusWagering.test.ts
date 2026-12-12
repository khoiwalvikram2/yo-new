/**
 * Sports stakes count toward a main-wallet bonus card (Wagering Wallet 'main', owner 2026-12-12) at settlement, so
 * the settlement step tells the wagering hook when the bet was placed (a card counts only bets placed after it was
 * activated) and queues no wagering for a void bet (a void, cancelled or refunded stake never counts). The stake carries
 * its bet ref 'sports:<bet id>' (bonus_wagering_contributions, 0027), so a re-declared result never counts it twice.
 *
 * No database: a drizzle pg-proxy answers the wallet, player and bonus reads.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { drizzle } from 'drizzle-orm/pg-proxy'
import { applySportsSingleBetSettlement, type SportsSingleBetSettlementRow } from './sportsSingleBetSettlementApply.js'

const PLACED = new Date('2026-12-12T09:30:00.000Z')

function fakeTx() {
  return drizzle(async (sqlText: string, _params: unknown[], method: string) => {
    const flat = sqlText.replace(/\s+/g, ' ').trim().toLowerCase()
    if (method === 'all' && flat.includes('from "wallets"')) return { rows: [[7]] }
    if (method === 'all' && flat.includes('from "users"')) return { rows: [['REGULAR']] }
    return { rows: [] }
  })
}

const bet = (over: Partial<SportsSingleBetSettlementRow> = {}): SportsSingleBetSettlementRow => ({
  id: '00000000-0000-0000-0000-00000000b101',
  userId: 77,
  stake: '100',
  liability: '100',
  price: '3',
  oddsSize: null,
  side: 'back',
  currency: 'INR',
  status: 'matched',
  createdAt: PLACED,
  ...over,
})

async function settle(outcome: 'won' | 'lost' | 'void', row = bet()) {
  const res = await applySportsSingleBetSettlement(
    fakeTx(),
    { bet: row, outcome, marketType: 'exchange', tenant: 'wl', marketId: 'm1', eventId: 'e1', resultId: 'r1', fallbackCurrency: 'INR' },
    async (_tx, betId) => ({ id: betId, userId: 77 }),
    (amount) => amount,
    () => 'INR',
  )
  assert.equal(res.ok, true)
  return res as Extract<typeof res, { ok: true }>
}

describe('the wagering a settled sports bet queues', () => {
  for (const outcome of ['won', 'lost'] as const) {
    test(`a ${outcome} bet queues its stake with the time it was placed`, async () => {
      const res = await settle(outcome)
      assert.deepEqual(res.postBonus, { userId: 77, tenant: 'wl', betAmount: 100, placedAt: PLACED, betRef: `sports:${bet().id}` })
    })
  }

  test('a void bet queues no wagering', async () => {
    const res = await settle('void')
    assert.equal(res.postBonus, undefined)
  })

  test('a bet row without its placement time still queues its stake', async () => {
    const res = await settle('lost', bet({ createdAt: undefined }))
    assert.deepEqual(res.postBonus, { userId: 77, tenant: 'wl', betAmount: 100, betRef: `sports:${bet().id}` })
  })
})
