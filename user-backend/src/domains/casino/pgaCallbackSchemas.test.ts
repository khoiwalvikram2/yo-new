import test from 'node:test'
import assert from 'node:assert/strict'
import { pgaBalanceSchema, pgaRollbackSchema, pgaTransactionSchema } from './pgaCallbackSchemas.js'

// PGA callback bodies (guide §4): only the required fields may be required, unknown fields are
// dropped, and amounts are decimal strings parsed to integer minor units.

test('minimal bodies parse: every optional field may be left out (zod v4 makes a bare transform key required)', () => {
  const tx = pgaTransactionSchema.parse({ txId: '01J0000000000000000000000A', playerId: '42', currency: 'INR' })
  assert.equal(tx.roundId, null); assert.equal(tx.roundClosed, false); assert.equal(tx.debit, null); assert.equal(tx.credit, null)
  assert.equal(tx.stats, null); assert.equal(tx.jackpotBet, null); assert.equal(tx.refTxId, null); assert.equal(tx.replayUrl, null)
  assert.equal(tx.transactionTime, null); assert.equal(tx.attempt, null); assert.equal(tx.traceId, null)
  const rb = pgaRollbackSchema.parse({ txId: '01J0000000000000000000000B', refTxId: '01J0000000000000000000000A', playerId: '42' })
  assert.equal(rb.reason, null); assert.equal(rb.currency, undefined)
  const bal = pgaBalanceSchema.parse({ playerId: '42' })
  assert.equal(bal.sessionId, null); assert.equal(bal.gameCode, null)
})

test('a full transaction body: amounts in minor units, ISO time, roundClosed as boolean or "true", unknown fields dropped', () => {
  const tx = pgaTransactionSchema.parse({
    txId: '01J0000000000000000000000C', traceId: 'trace', attempt: 3, siteId: 'site', sessionId: 'sess', playerId: '42',
    providerId: 'jili', gameCode: 'jili_x', gameType: 'slots', roundId: 'r-1', roundClosed: 'true', roundType: 'FREESPIN',
    currency: 'INR', debit: { amount: '10.25', kind: 'BET' }, credit: { amount: '1.500', kind: 'WIN' },
    stats: { validBet: '10.25', validWin: null }, jackpotBet: '0.01', jackpotWin: null, refTxId: '01J0000000000000000000000Z',
    replayUrl: 'https://replay.example/x', transactionTime: '2026-12-05T10:00:00.123Z', meta: { anything: 1 }, brandNewField: true,
  })
  assert.deepEqual(tx.debit, { amount: 1025, kind: 'BET' }); assert.deepEqual(tx.credit, { amount: 150, kind: 'WIN' })
  assert.deepEqual(tx.stats, { validBet: 1025, validWin: null }); assert.equal(tx.jackpotBet, 1)
  assert.equal(tx.roundClosed, true); assert.equal(tx.attempt, 3)
  assert.equal(tx.transactionTime?.toISOString(), '2026-12-05T10:00:00.123Z')
  assert.equal('meta' in tx, false); assert.equal('brandNewField' in tx, false)
})

test('money that is not a 2-decimal, non-negative decimal string is refused', () => {
  const base = { txId: '01J0000000000000000000000D', playerId: '42', currency: 'INR' }
  for (const amount of ['1.234', '-1.00', 'abc', '', '1e3', '1,000.00', null, true]) {
    assert.equal(pgaTransactionSchema.safeParse({ ...base, debit: { amount, kind: 'BET' } }).success, false, String(amount))
  }
  assert.equal(pgaTransactionSchema.safeParse({ ...base, debit: { kind: 'BET' } }).success, false, 'an item needs an amount')
  assert.equal(pgaTransactionSchema.safeParse({ ...base, stats: { validBet: '0.001' } }).success, false)
  // A JSON number with 2 decimals is tolerated; the guide asks for strings but a float with no third digit loses nothing.
  assert.deepEqual(pgaTransactionSchema.parse({ ...base, debit: { amount: 10.5, kind: 'BET' } }).debit, { amount: 1050, kind: 'BET' })
})

test('ids are bounded to the column widths and required ids must be present', () => {
  assert.equal(pgaTransactionSchema.safeParse({ txId: 'x'.repeat(65), playerId: '42', currency: 'INR' }).success, false)
  assert.equal(pgaTransactionSchema.safeParse({ playerId: '42', currency: 'INR' }).success, false)
  assert.equal(pgaTransactionSchema.safeParse({ txId: 'a', currency: 'INR' }).success, false)
  assert.equal(pgaTransactionSchema.safeParse({ txId: 'a', playerId: '42' }).success, false, 'currency is required on /transaction')
  assert.equal(pgaRollbackSchema.safeParse({ txId: 'a', playerId: '42' }).success, false, 'refTxId is required on /rollback')
  // Free text is cut to its column, never refused.
  assert.equal(pgaTransactionSchema.parse({ txId: 'a', playerId: '42', currency: 'INR', debit: { amount: '1.00', kind: 'K'.repeat(80) } }).debit?.kind?.length, 32)
})
