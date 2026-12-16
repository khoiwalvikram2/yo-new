import test from 'node:test'
import assert from 'node:assert/strict'
import { hourBounds, hoursIn, reconcileHourly, reconcileRounds, reconcileTransactions, rupees, splitWindows, type GwReceipt, type GwRound } from './pgaReconcile.js'

const window = { from: new Date('2026-12-05T10:00:00.000Z'), to: new Date('2026-12-05T11:00:00.000Z') }
const at = (min: number) => new Date(window.from.getTime() + min * 60_000)
const iso = (min: number) => at(min).toISOString()

function receipt(over: Partial<GwReceipt> & { txId: string }): GwReceipt {
  return { operation: 'transaction', code: 'OK', playerId: '7', debitCents: null, creditCents: null, refTxId: null, rolledBackBy: null, createdAt: at(5), ...over }
}

test('windows: feeds are cut into 30-minute pieces; reports run on whole UTC hours', () => {
  assert.deepEqual(splitWindows(window.from, window.to), [
    { from: '2026-12-05T10:00:00.000Z', to: '2026-12-05T10:30:00.000Z' },
    { from: '2026-12-05T10:30:00.000Z', to: '2026-12-05T11:00:00.000Z' },
  ])
  assert.deepEqual(splitWindows(at(-2), at(61)).map((w) => w.to), ['2026-12-05T10:28:00.000Z', '2026-12-05T10:58:00.000Z', '2026-12-05T11:01:00.000Z'], 'the last piece stops at `to`')
  const b = hourBounds(at(5), at(65))
  assert.equal(b.from.toISOString(), '2026-12-05T10:00:00.000Z')
  assert.equal(b.to.toISOString(), '2026-12-05T12:00:00.000Z')
  assert.deepEqual(hoursIn(b), ['2026-12-05T10:00:00.000Z', '2026-12-05T11:00:00.000Z'])
  assert.equal(rupees(-1505), '-15.05'); assert.equal(rupees(null), '-')
})

test('transactions: a clean hour reconciles with no findings (combined request, rollback, stats tick, promotion and its revoke)', () => {
  const pgaRows = [
    // A combined request is two rows with one txId; it was rolled back later (the rows keep their amounts).
    { txId: 'tx1', type: 'BET', status: 'ROLLED_BACK', amount: '10.00', createdAt: iso(1) },
    { txId: 'tx1', type: 'WIN', status: 'ROLLED_BACK', amount: '25.00', createdAt: iso(1) },
    // The rollback's amount is the net balance change: +10 refunded, -25 taken back.
    { txId: 'rb1', type: 'ROLLBACK', status: 'COMPLETED', amount: '-15.00', refTxId: 'tx1', createdAt: iso(2) },
    { txId: 'tx2', type: 'BET', status: 'COMPLETED', amount: '5.00', createdAt: iso(3) },
    { txId: 'tx3', type: 'STATS_TICK', status: 'COMPLETED', amount: null, createdAt: iso(4) },
    { txId: 'tx4', type: 'ROUND_CLOSE', status: 'COMPLETED', amount: null, createdAt: iso(4) },
    { txId: 'tx5', type: 'ADJUSTMENT', status: 'COMPLETED', amount: '3.00', createdAt: iso(6) },
  ]
  const promoRows = [
    { txId: 'p1', direction: 'CREDIT', status: 'ROLLED_BACK', amount: '50.00', createdAt: iso(7) },
    { txId: 'p2', direction: 'DEBIT', status: 'COMPLETED', amount: '50.00', refTxId: 'p1', createdAt: iso(8) },
  ]
  const gw = [
    receipt({ txId: 'tx1', debitCents: 1000, creditCents: 2500, rolledBackBy: 'rb1' }),
    receipt({ operation: 'rollback', txId: 'rb1', refTxId: 'tx1' }),
    receipt({ txId: 'tx2', debitCents: 500 }),
    receipt({ txId: 'tx3' }),
    receipt({ txId: 'tx4' }),
    receipt({ txId: 'tx5', creditCents: 300 }),
    // A promotion revoke is its own opposite-direction transaction: the original stays booked.
    receipt({ txId: 'p1', creditCents: 5000 }),
    receipt({ txId: 'p2', debitCents: 5000 }),
  ]
  const r = reconcileTransactions({ window, pgaRows, promoRows, gw })
  assert.deepEqual(r.findings, [])
  assert.equal(r.pgaItems, 9)
  assert.equal(r.gwReceipts, 8)
})

test('transactions: every kind of disagreement is reported, at the right level', () => {
  const pgaRows = [
    { txId: 'missing', type: 'BET', status: 'COMPLETED', amount: '1.00', createdAt: iso(1) },
    { txId: 'missing2', type: 'BET', status: 'COMPLETED', amount: '1.00', createdAt: iso(1) },
    { txId: 'missing2', type: 'WIN', status: 'COMPLETED', amount: '3.00', createdAt: iso(1) },
    { txId: 'refused', type: 'BET', status: 'COMPLETED', amount: '1.00', createdAt: iso(1) },
    { txId: 'rejected', type: 'BET', status: 'REJECTED', amount: '1.00', createdAt: iso(1) },
    { txId: 'amount', type: 'BET', status: 'COMPLETED', amount: '2.00', createdAt: iso(1) },
    { txId: 'notrolled', type: 'BET', status: 'ROLLED_BACK', amount: '1.00', createdAt: iso(1) },
    { txId: 'notrolled', type: 'WIN', status: 'ROLLED_BACK', amount: '1.50', createdAt: iso(1) },
    { txId: 'wewrolled', type: 'BET', status: 'COMPLETED', amount: '1.00', createdAt: iso(1) },
    { txId: 'rbx', type: 'ROLLBACK', status: 'COMPLETED', amount: '1.00', refTxId: 'wewrolled', createdAt: iso(2) },
    { txId: 'pending', type: 'BET', status: 'PENDING', amount: '1.00', createdAt: iso(1) },
    { txId: 'redeliver', type: 'BET', status: 'DELIVERY_FAILED', amount: '1.00', createdAt: iso(1) },
    { txId: 'manual', type: 'BET', status: 'MANUAL', amount: '1.00', createdAt: iso(1) },
    { txId: 'strange', type: 'BET', status: 'SOMETHING_NEW', amount: '1.00', createdAt: iso(1) },
    { txId: 'winonly', type: 'WIN', status: 'COMPLETED', amount: '4.00', createdAt: iso(1) },
    // Ingested a moment after the window: not judged, but it does count as listed for our receipt.
    { txId: 'edge', type: 'BET', status: 'COMPLETED', amount: '1.00', createdAt: new Date(window.to.getTime() + 30_000).toISOString() },
  ]
  const gw = [
    receipt({ txId: 'refused', code: 'INSUFFICIENT_FUNDS' }),
    receipt({ txId: 'rejected', debitCents: 100 }),
    receipt({ txId: 'amount', debitCents: 100 }),
    receipt({ txId: 'notrolled', debitCents: 100, creditCents: 150 }),
    receipt({ txId: 'wewrolled', debitCents: 100, rolledBackBy: 'rbx' }),
    receipt({ operation: 'rollback', txId: 'rbx', refTxId: 'wewrolled' }),
    receipt({ txId: 'redeliver', debitCents: 100 }),
    receipt({ txId: 'winonly', debitCents: 100, creditCents: 400 }),
    receipt({ txId: 'edge', debitCents: 100, createdAt: new Date(window.to.getTime() - 1000) }),
    receipt({ txId: 'unlisted', debitCents: 700 }),
    receipt({ txId: 'unlisted-zero', debitCents: 0 }),
    receipt({ operation: 'rollback', txId: 'rb-unlisted', refTxId: 'nothing' }),
    // Written before the window: not judged.
    receipt({ txId: 'old', debitCents: 100, createdAt: at(-10) }),
  ]
  const r = reconcileTransactions({ window, pgaRows, promoRows: [], gw })
  const by = (key: string) => r.findings.filter((f) => f.key === key).map((f) => `${f.level}: ${f.message}`)
  assert.match(by('missing').join(), /^error: PGA COMPLETED transaction missing; GW has no record of it$/)
  assert.deepEqual(by('missing2'), ['error: PGA COMPLETED transaction missing2; GW has no record of it'], 'a combined request is one finding')
  assert.match(by('refused').join(), /^error: .*GW answered INSUFFICIENT_FUNDS/)
  assert.match(by('rejected').join(), /^error: PGA REJECTED .* but GW booked it/)
  assert.match(by('amount').join(), /^error: BET amount: PGA 2\.00, GW debit 1\.00/)
  assert.deepEqual(by('notrolled'), ['error: PGA says transaction notrolled was rolled back; GW has not rolled it back'], 'reported once, not once per row')
  assert.match(by('wewrolled').join(), /^error: GW rolled transaction wewrolled back \(by rbx\); PGA still has it COMPLETED/)
  assert.equal(by('rbx').length, 0,'the rollback net agrees with the reversed debit (1.00)')
  assert.match(by('pending').join(), /^info: PGA still PENDING/)
  assert.match(by('redeliver').join(), /^warning: PGA DELIVERY_FAILED .* GW booked it/)
  assert.match(by('manual').join(), /^warning: PGA escalated .* MANUAL/)
  assert.match(by('strange').join(), /^warning: PGA status "SOMETHING_NEW"/)
  assert.deepEqual(by('winonly'), ['warning: GW booked a debit of 1.00; PGA lists no BET item for it'])
  assert.deepEqual(by('edge'), [], 'listed by PGA just past the window edge')
  assert.match(by('unlisted').join(), /^error: GW booked unlisted \(debit 7\.00, credit -\); PGA lists it in neither/)
  assert.match(by('unlisted-zero').join(), /^info: GW acknowledged unlisted-zero \(no money moved\)/)
  assert.match(by('rb-unlisted').join(), /^info: GW acknowledged rollback rb-unlisted \(nothing to reverse\)/)
  assert.deepEqual(by('old'), [])

  // Without PGA's /promotions, money PGA's game feed does not list may be campaign money: a warning.
  const blind = reconcileTransactions({ window, pgaRows, promoRows: [], gw, promotionsAvailable: false })
  const unlisted = blind.findings.find((f) => f.key === 'unlisted')!
  assert.equal(unlisted.level, 'warning'); assert.match(unlisted.message, /could not be read/)
  assert.equal(blind.findings.find((f) => f.key === 'missing')!.level, 'error', 'the game feed is still checked in full')
})

test('transactions: a rollback whose net change disagrees, and a promotion amount that disagrees', () => {
  const r = reconcileTransactions({
    window,
    pgaRows: [
      { txId: 'tx1', type: 'BET', status: 'ROLLED_BACK', amount: '10.00', createdAt: iso(1) },
      { txId: 'tx1', type: 'WIN', status: 'ROLLED_BACK', amount: '4.00', createdAt: iso(1) },
      { txId: 'rb1', type: 'ROLLBACK', status: 'COMPLETED', amount: '10.00', refTxId: 'tx1', createdAt: iso(2) },
    ],
    promoRows: [{ txId: 'p1', direction: 'CREDIT', status: 'COMPLETED', amount: '50.00', createdAt: iso(3) }],
    gw: [
      receipt({ txId: 'tx1', debitCents: 1000, creditCents: 400, rolledBackBy: 'rb1' }),
      receipt({ operation: 'rollback', txId: 'rb1', refTxId: 'tx1' }),
      receipt({ txId: 'p1', creditCents: 4000 }),
    ],
  })
  assert.deepEqual(r.findings.map((f) => [f.level, f.check, f.key, f.message]), [
    ['error', 'transactions', 'rb1', 'ROLLBACK net change: PGA 10.00, GW 6.00 (refTxId tx1)'],
    ['error', 'promotions', 'p1', 'CREDIT amount: PGA 50.00, GW 40.00'],
  ])
})

test('rounds: valid bet / win and status per round, both ways', () => {
  const gwRound = (over: Partial<GwRound> & { roundId: string }): GwRound => ({ userId: 7, status: 'lost', validBetCents: 0, validWinCents: 0, createdAt: at(5), ...over })
  const r = reconcileRounds({
    window,
    pgaRounds: [
      { playerId: '7', roundId: 'r-ok', status: 'CLOSED', bets: '1.10', wins: '0.00', createdAt: iso(1) },
      { playerId: '7', roundId: 'r-diff', status: 'CLOSED', bets: '3.00', wins: '1.00', createdAt: iso(1) },
      { playerId: '7', roundId: 'r-none', status: 'CLOSED', bets: '2.00', wins: '0', createdAt: iso(1) },
      { playerId: '7', roundId: 'r-empty', status: 'CLOSED', bets: '0', wins: '0', createdAt: iso(1) },
      { playerId: '7', roundId: 'r-open', status: 'OPEN', bets: '1.00', wins: '0', createdAt: iso(1) },
      { playerId: '7', roundId: 'r-void', status: 'CLOSED', bets: '0', wins: '0', createdAt: iso(1) },
    ],
    gwRounds: [
      gwRound({ roundId: 'r-ok', validBetCents: 110 }),
      gwRound({ roundId: 'r-diff', status: 'won', validBetCents: 300, validWinCents: 50 }),
      gwRound({ roundId: 'r-open', status: 'won', validBetCents: 100 }),
      gwRound({ roundId: 'r-void', status: 'void' }),
      gwRound({ roundId: 'r-ours', status: 'active', validBetCents: 900 }),
    ],
  })
  assert.deepEqual(r.findings.map((f) => [f.level, f.key, f.message]), [
    ['error', '7:r-diff', 'bets / wins: PGA 3.00 / 1.00, GW 3.00 / 0.50'],
    ['warning', '7:r-none', 'PGA round (bets 2.00, wins 0.00) has no GW bet row (a game GW does not list pays to cash without one)'],
    ['info', '7:r-empty', 'PGA round with no turnover has no GW bet row'],
    ['warning', '7:r-open', 'status: PGA OPEN, GW won'],
    ['warning', '7:r-ours', 'GW bet row (active, valid bet 9.00) is not in PGA /rounds'],
  ])
  assert.equal(r.pgaRounds, 6); assert.equal(r.gwRounds, 5)
})

test('hourly: PGA rows are summed per hour (one row per game and player) and compared with ours', () => {
  const hours = ['2026-12-05T10:00:00.000Z', '2026-12-05T11:00:00.000Z', '2026-12-05T12:00:00.000Z']
  const r = reconcileHourly({
    hours,
    pgaRows: [
      { hourUtc: '2026-12-05T10:00:00.000Z', betAmount: '10.00', winAmount: '4.00' },
      { hourUtc: '2026-12-05T10:00:00.000Z', betAmount: '5.00', winAmount: '0' },
      { hourUtc: '2026-12-05T11:00:00.000Z', betAmount: '2.00', winAmount: '1.00' },
    ],
    gwHours: new Map([
      ['2026-12-05T10:00:00.000Z', { betCents: 1500, winCents: 400 }],
      ['2026-12-05T11:00:00.000Z', { betCents: 200, winCents: 0 }],
    ]),
  })
  assert.deepEqual(r.table.map((h) => [h.hour.slice(11, 13), h.pga.betCents, h.pga.winCents, h.gw.betCents, h.gw.winCents]), [
    ['10', 1500, 400, 1500, 400],
    ['11', 200, 100, 200, 0],
    ['12', 0, 0, 0, 0],
  ])
  assert.deepEqual(r.findings.map((f) => [f.level, f.key, f.message]), [
    ['error', '2026-12-05T11:00:00.000Z', 'valid bet / win: PGA 2.00 / 1.00 (GGR 1.00), GW 2.00 / 0.00 (GGR 2.00)'],
  ])
  assert.deepEqual(r.totals, { pga: { betCents: 1700, winCents: 500 }, gw: { betCents: 1700, winCents: 400 } })

  // A transaction near the hour edge in the next hour on one side: the totals agree, so a warning.
  const edge = reconcileHourly({
    hours: hours.slice(0, 2),
    pgaRows: [{ hourUtc: '2026-12-05T10:00:00.000Z', betAmount: '3.00', winAmount: '0' }],
    gwHours: new Map([['2026-12-05T11:00:00.000Z', { betCents: 300, winCents: 0 }]]),
  })
  assert.deepEqual(edge.findings.map((f) => f.level), ['warning', 'warning'])
  assert.match(edge.findings[0]!.message, /the totals over the range agree$/)
})
