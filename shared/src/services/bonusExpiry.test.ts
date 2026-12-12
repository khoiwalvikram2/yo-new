/**
 * A bonus card that reaches its expiry is expired (client spec, owner approved 2026-12-12).
 *
 * Expiry = awardedAt + campaign.expiryBonusDays, counted in IST days (the rule the activation check already used and
 * the date the card shows). A campaign with no expiryBonusDays never expires; a completed card never expires.
 *
 *  - A pending card past its expiry can no longer be activated: it becomes 'expired' (remark 'Expired before
 *    activation'), with no money moved.
 *  - An active card whose wagering is not complete by its expiry becomes 'expired' (remark 'Expired before wagering
 *    was complete') and the bonus money left in the bonus wallet is removed: wallets.bonus to 0, with a ledger_entries
 *    debit and a wallet_ledger row of type/category bonus_expired. Cash is never touched. One transaction per card,
 *    with the wallet row and then the card row locked (the bet paths lock the wallet before the card, so the same
 *    order cannot deadlock them), and the card re-checked under the lock: a card whose wagering completed, or that
 *    another run already expired, is left alone. Safe to run twice and concurrently.
 *
 * No database: a drizzle pg-proxy answers the reads and records every statement. The same rules against real
 * Postgres, and two concurrent runs, are in user-backend/src/repos/bonusExpiry.integration.test.ts.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  BONUS_EXPIRED_BEFORE_ACTIVATION_REMARK,
  BONUS_EXPIRED_BEFORE_WAGERING_REMARK,
  bonusAwardExpiresAt,
  expireOverdueBonusAwards,
} from './bonusExpiry.js'
import { has, insertedValues, sqlFake, type Route, type Statement } from './__tests__/sqlFake.js'

const USER = 4810
const TENANT = 'expiry-test'
const NOW = new Date('2026-12-12T12:00:00.000Z')

describe('the expiry date of a card', () => {
  const awarded = new Date('2026-12-01T20:30:00.000Z') // 02:00 IST on 2 Dec

  test('is awardedAt plus the campaign\'s expiry days, in whole IST days', () => {
    assert.equal(bonusAwardExpiresAt(awarded, 3)?.toISOString(), '2026-12-04T20:30:00.000Z')
    assert.equal(bonusAwardExpiresAt(awarded.toISOString(), '3')?.toISOString(), '2026-12-04T20:30:00.000Z')
    assert.equal(bonusAwardExpiresAt(awarded, 2.9)?.toISOString(), '2026-12-03T20:30:00.000Z', 'part days are dropped, as the activation check does')
  })

  test('a campaign with no expiry days (or less than one) never expires; nor does a card with no award time', () => {
    for (const days of [null, undefined, 0, 0.5, -1, 'x', Number.NaN]) assert.equal(bonusAwardExpiresAt(awarded, days), null, String(days))
    assert.equal(bonusAwardExpiresAt(null, 3), null)
  })

  test('the remarks say why the card expired', () => {
    assert.equal(BONUS_EXPIRED_BEFORE_ACTIVATION_REMARK, 'Expired before activation')
    assert.equal(BONUS_EXPIRED_BEFORE_WAGERING_REMARK, 'Expired before wagering was complete')
  })
})

type Locked = {
  id: number
  user_id: number
  status: string
  campaign_id: number
  currency: string
  current_wagering: string
  wagering_req: string
  awarded_at: string
  expiry_bonus_days: number | null
}
const overdueActive = (over: Partial<Locked> = {}): Locked => ({
  id: 31, user_id: USER, status: 'active', campaign_id: 7, currency: 'INR', current_wagering: '100', wagering_req: '500',
  awarded_at: '2026-12-01T06:00:00.000Z', expiry_bonus_days: 3, ...over,
})

function world(opts: {
  pendingExpired?: Record<string, unknown>[]
  candidates?: Record<string, unknown>[]
  locked?: Locked[] | ((s: Statement) => Locked[])
  wallet?: Record<string, unknown>[]
  extra?: Route[]
}) {
  return sqlFake([
    ...(opts.extra ?? []),
    // The pending cards past expiry, expired in one statement.
    { match: (s) => s.flat.startsWith('update "bonus_awards"') && s.params.includes('pending'), rows: opts.pendingExpired ?? [] },
    { match: has('from "wallets"', 'for update'), rows: opts.wallet ?? [{ id: 900, bonus: '250' }] },
    { match: has('from "bonus_awards"', 'for update'), rows: opts.locked ?? [overdueActive()] },
    // The Roll Over cards stuck at Wagering 0 the run releases (bonusZeroWagering.test.ts): none here.
    { match: (s) => s.flat.startsWith('select') && s.flat.includes('"wagering_req", 0) <= 0'), rows: [] },
    // The active cards past expiry with wagering left (read before any lock).
    { match: (s) => s.flat.startsWith('select') && s.flat.includes('from "bonus_awards"'), rows: opts.candidates ?? [] },
  ])
}

function transactions(statements: Statement[]): Statement[][] {
  const out: Statement[][] = []
  let cur: Statement[] | null = null
  for (const s of statements) {
    if (s.flat === 'begin') cur = []
    else if (s.flat === 'commit' || s.flat === 'rollback') {
      if (cur) out.push(cur)
      cur = null
    } else if (cur) cur.push(s)
  }
  return out
}

const walletUpdates = (st: Statement[]) => st.filter((s) => s.flat.startsWith('update "wallets"'))
const ledgerInserts = (st: Statement[]) => st.filter((s) => s.flat.startsWith('insert into "ledger_entries"'))
const walletLedgerInserts = (st: Statement[]) => st.filter((s) => s.flat.startsWith('insert into "wallet_ledger"'))
const awardUpdates = (st: Statement[]) => st.filter((s) => s.flat.startsWith('update "bonus_awards"'))

describe('pending cards past their expiry', () => {
  test('become expired in one statement, scoped to the player, with completed_at and the remark; no money moves', async () => {
    const fake = world({ pendingExpired: [{ id: 21, user_id: USER }] })
    const result = await expireOverdueBonusAwards({ userId: USER, tenant: TENANT, now: NOW, tx: fake.db })
    assert.deepEqual(result.pendingExpired, [{ id: 21, userId: USER }])

    const [update] = awardUpdates(fake.statements)
    assert.ok(update, 'the pending cards are updated')
    for (const p of ['expired', 'pending', BONUS_EXPIRED_BEFORE_ACTIVATION_REMARK, USER, TENANT]) {
      assert.ok(update.params.includes(p), `the update carries ${String(p)}`)
    }
    assert.match(update.flat, /"status" = \$\d+/)
    assert.match(update.flat, /"completed_at" = \$\d+/)
    assert.match(update.flat, /"admin_status_updated_by_remark" = \$\d+/)
    assert.match(update.flat, /from "bonus_campaigns"/, 'the expiry days come from the card\'s campaign')
    assert.match(update.flat, /"expiry_bonus_days" >= \$\d+/)
    assert.match(update.flat, /make_interval\(days => "bonus_campaigns"."expiry_bonus_days"\)/)
    assert.match(update.flat, /at time zone 'asia\/kolkata'/, 'days are counted in IST, as the activation check does')
    assert.ok(update.params.includes(NOW.toISOString()), 'compared with the run\'s clock')
    assert.equal(walletUpdates(fake.statements).length + ledgerInserts(fake.statements).length, 0, 'no money moves')
  })

  test('the scheduled run (no player, no tenant) covers every player of every tenant', async () => {
    const fake = world({})
    await expireOverdueBonusAwards({ now: NOW, tx: fake.db })
    const [update] = awardUpdates(fake.statements)
    assert.ok(update)
    assert.doesNotMatch(update.flat, /"user_id" = \$/)
    assert.doesNotMatch(update.flat, /"tenant" = \$/)
  })
})

describe('active cards past their expiry with wagering left', () => {
  const candidate = { id: 31, user_id: USER, tenant: TENANT }

  test('the candidates read is scoped to active cards whose wagering is not complete', async () => {
    const fake = world({ candidates: [] })
    await expireOverdueBonusAwards({ userId: USER, tenant: TENANT, now: NOW, tx: fake.db })
    const read = fake.statements.find((s) => s.flat.startsWith('select') && s.flat.includes('from "bonus_awards"'))
    assert.ok(read)
    assert.ok(read.params.includes('active'))
    assert.match(read.flat, /coalesce\("bonus_awards"."current_wagering", 0\) < coalesce\("bonus_awards"."wagering_req", 0\)/)
    assert.match(read.flat, /make_interval/)
    assert.equal(transactions(fake.statements).length, 0, 'nothing to expire, no transaction')
  })

  test('lock the wallet then the card, zero the bonus wallet with bonus_expired ledger rows, and expire the card', async () => {
    const fake = world({ candidates: [candidate] })
    const result = await expireOverdueBonusAwards({ userId: USER, tenant: TENANT, now: NOW, tx: fake.db })
    assert.deepEqual(result.activeExpired, [{ awardId: 31, userId: USER, tenant: TENANT, bonusRemoved: 250 }])
    assert.equal(result.failed, 0)

    const [tx] = transactions(fake.statements)
    assert.ok(tx, 'the card is expired inside a transaction')
    assert.ok(has('from "wallets"', 'for update')(tx[0]), `the wallet row is locked first; got: ${tx[0]?.flat}`)
    assert.ok(tx[0].params.includes(USER) && tx[0].params.includes(TENANT), 'the player\'s wallet of the card\'s tenant')
    assert.ok(has('from "bonus_awards"', 'for update')(tx[1]), `then the card row; got: ${tx[1]?.flat}`)
    assert.ok(tx[1].params.includes(31))

    const [walletUpdate] = walletUpdates(tx)
    assert.equal(walletUpdates(tx).length, 1)
    assert.match(walletUpdate.flat, /^update "wallets" set "bonus" = \$1 where/, 'only the bonus wallet is set; cash is not touched')
    assert.ok(walletUpdate.params.includes('0') && walletUpdate.params.includes(900))

    const [ledger] = ledgerInserts(tx)
    const lv = insertedValues(ledger)
    assert.equal(lv.type, 'debit')
    assert.equal(lv.amount, '250')
    assert.equal(lv.balance_before, '250')
    assert.equal(lv.balance_after, '0')
    assert.equal(lv.wallet_id, 900)
    assert.equal(lv.tenant, TENANT)
    const meta = JSON.parse(String(lv.meta))
    assert.equal(meta.type, 'bonus_expired')
    assert.equal(meta.bonusAwardId, 31)
    assert.equal(meta.campaignId, 7)

    const [wl] = walletLedgerInserts(tx)
    const wv = insertedValues(wl)
    assert.equal(wv.category, 'bonus_expired')
    assert.equal(wv.wallet_type, 'bonus')
    assert.equal(wv.direction, 'debit')
    assert.equal(wv.amount, '250')
    assert.equal(wv.balance_before, '250')
    assert.equal(wv.balance_after, '0')
    assert.equal(wv.reference_type, 'bonus_award')
    assert.equal(wv.reference_id, '31')

    const [expire] = awardUpdates(tx)
    assert.equal(awardUpdates(tx).length, 1)
    for (const p of ['expired', 'active', BONUS_EXPIRED_BEFORE_WAGERING_REMARK, 31]) assert.ok(expire.params.includes(p), `the card update carries ${String(p)}`)
    assert.match(expire.flat, /"completed_at" = \$\d+/)
  })

  for (const [why, locked] of [
    ['its wagering completed meanwhile (it was completed and released)', overdueActive({ status: 'completed', current_wagering: '500' })],
    ['another run already expired it', overdueActive({ status: 'expired' })],
    ['its wagering is complete', overdueActive({ current_wagering: '500' })],
    ['it is not past its expiry by the run\'s clock', overdueActive({ awarded_at: '2026-12-10T06:00:00.000Z' })],
    ['its campaign has no expiry days', overdueActive({ expiry_bonus_days: null })],
  ] as const) {
    test(`a card re-checked under the lock is left alone when ${why}`, async () => {
      const fake = world({ candidates: [candidate], locked: [locked] })
      const result = await expireOverdueBonusAwards({ userId: USER, tenant: TENANT, now: NOW, tx: fake.db })
      assert.deepEqual(result.activeExpired, [])
      const all = transactions(fake.statements).flat()
      assert.equal(walletUpdates(all).length + ledgerInserts(all).length + walletLedgerInserts(all).length, 0, 'no money moves')
      assert.equal(awardUpdates(all).length, 0, 'the card is not changed')
    })
  }

  test('an empty bonus wallet: the card is expired, no ledger row is written', async () => {
    const fake = world({ candidates: [candidate], wallet: [{ id: 900, bonus: '0' }] })
    const result = await expireOverdueBonusAwards({ userId: USER, tenant: TENANT, now: NOW, tx: fake.db })
    assert.deepEqual(result.activeExpired, [{ awardId: 31, userId: USER, tenant: TENANT, bonusRemoved: 0 }])
    const [tx] = transactions(fake.statements)
    assert.equal(walletUpdates(tx).length + ledgerInserts(tx).length + walletLedgerInserts(tx).length, 0)
    assert.equal(awardUpdates(tx).length, 1)
  })

  test('one card failing does not stop the others; the failure is counted', async () => {
    const original = console.error
    console.error = () => {}
    try {
      const fake = world({
        candidates: [candidate, { id: 32, user_id: USER + 1, tenant: TENANT }],
        locked: (s) => {
          if (s.params.includes(31)) throw new Error('lock timeout')
          return [overdueActive({ id: 32, user_id: USER + 1 })]
        },
      })
      const result = await expireOverdueBonusAwards({ now: NOW, tx: fake.db })
      assert.equal(result.failed, 1)
      assert.deepEqual(result.activeExpired.map((r) => r.awardId), [32])
      assert.ok(fake.statements.some((s) => s.flat === 'rollback'), 'the failed card\'s transaction is rolled back')
    } finally {
      console.error = original
    }
  })
})
