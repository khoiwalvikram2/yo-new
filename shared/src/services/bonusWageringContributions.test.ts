/**
 * Bonus wagering accounting (owner approved 2026-12-12; migration 0027 bonus_wagering_contributions):
 *  1. a stake counts toward a card once per bet: a re-settled result or a repeated provider callback with the same
 *     bet_ref counts nothing more (insert ... on conflict; the card is written only when the row was recorded now);
 *  2. a rollback / re-declare / refund takes the bet's recorded amount back while the card is still active and marks
 *     the row reversed; a card no longer active keeps its wagering (no claw-back of a paid release);
 *  3. the card's wagering is an atomic SQL increment guarded on status 'active', the card completes in the same
 *     statement, and the bonus is released only when that statement returned the card as completed;
 *  4. a bet placed before a card's activation never counts toward it (main and bonus cards alike).
 *
 * No database: a drizzle pg-proxy (sqlFake) answers the reads and records every statement.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { has, sqlFake, type Statement } from './__tests__/sqlFake.js'
import { updateBonusWagering } from './bonusService.js'
import { reverseBonusWagering } from './bonusWageringContributions.js'

const USER = 7
const TENANT = 'wl'
const ACTIVATED = '2026-12-12T10:00:00.000Z'

const card = (over: Record<string, unknown> = {}) => ({
  id: 41, campaign_id: 3, user_id: USER, domain: 'global', type: 'deposit', amount: '100', currency: 'INR',
  wagering_req: '100', current_wagering: '50', status: 'active', rules_json: {}, distribution_type: 'roll_over',
  wagering_wallet: null, activated_at: ACTIVATED, ...over,
})

type WorldOpts = {
  cards?: Record<string, unknown>[]
  /** The contribution insert records the bet (true) or finds it already counted (false). */
  recorded?: boolean
  /** The card under its lock: still active or not. */
  lockedActive?: boolean
  /** The status the increment returns (the DB computes it); null: the guarded update matched no row. */
  written?: 'active' | 'completed' | null
}

function world(opts: WorldOpts = {}) {
  const { recorded = true, lockedActive = true, written = 'active' } = opts
  return sqlFake([
    {
      match: has('select', 'from "bonus_awards"', 'inner join "bonus_campaigns"', '"current_wagering"', '"rules_json"'),
      rows: opts.cards ?? [card()],
    },
    { match: has('select', 'from "wallets"', 'for update'), rows: [{ id: 900, cash: '1000', bonus: '40', exposure: '0' }] },
    { match: (s) => s.flat.startsWith('select') && s.flat.includes('from "bonus_awards"') && s.flat.includes('for update'), rows: lockedActive ? [{ id: 41 }] : [] },
    { match: has('insert into "bonus_wagering_contributions"'), rows: recorded ? [{ id: 1 }] : [] },
    {
      match: (s) => s.flat.startsWith('update "bonus_awards"') && s.flat.includes('"current_wagering" = coalesce('),
      rows: written ? [{ id: 41, current_wagering: '70', wagering_req: '100', status: written }] : [],
    },
    // releaseRollOverBonusToCash's read of the card (bonus-wallet path).
    {
      match: has('select', '"completed_at"', 'from "bonus_awards"'),
      rows: [{ amount: '100', wagering_req: '100', current_wagering: '100', status: 'completed', completed_at: null, distribution_type: 'roll_over', release_type: 'bonus_amount_only', currency: 'INR', wagering_wallet: null }],
    },
    { match: has('select', 'from "wallets"'), rows: [{ id: 900, user_id: USER, tenant: TENANT, cash: '1000', bonus: '40', exposure: '0' }] },
  ])
}

const flat = (st: Statement[]) => st.map((s) => s.flat)
const contributionInserts = (st: Statement[]) => st.filter((s) => s.flat.startsWith('insert into "bonus_wagering_contributions"'))
const wageringWrites = (st: Statement[]) => st.filter((s) => s.flat.startsWith('update "bonus_awards"') && s.flat.includes('"current_wagering"'))
const released = (st: Statement[]) => flat(st).some((s) => s.startsWith('update "wallets"'))

describe('1. a bet counts toward a card once', () => {
  test('the stake is recorded per (card, bet_ref) with an on-conflict insert before the card is written', async () => {
    const { db, statements } = world()
    await updateBonusWagering(USER, TENANT, 20, 'casino', 'g1', 'bonus', db, { betRef: 'casino:gap:b1' })
    const [ins] = contributionInserts(statements)
    assert.ok(ins, 'no contribution row was recorded')
    assert.match(ins.flat, /on conflict \("award_id", ?"bet_ref"\) do update/)
    assert.match(ins.flat, /where "bonus_wagering_contributions"\."reversed_at" is not null/, 'only a reversed row may be counted again')
    assert.ok(ins.params.includes(41) && ins.params.includes('casino:gap:b1') && ins.params.includes('20.00'), JSON.stringify(ins.params))
    const write = wageringWrites(statements)[0]
    assert.ok(write, 'the card was not written')
    assert.ok(statements.indexOf(ins) < statements.indexOf(write), 'the contribution is recorded before the card is written')
  })

  test('a bet already counted for the card (the insert records nothing) adds no wagering', async () => {
    const { db, statements } = world({ recorded: false })
    await updateBonusWagering(USER, TENANT, 20, 'casino', 'g1', 'bonus', db, { betRef: 'casino:gap:b1' })
    assert.equal(contributionInserts(statements).length, 1)
    assert.equal(wageringWrites(statements).length, 0, 'a duplicate settlement counted the stake again')
    assert.equal(released(statements), false)
  })

  test('a card no longer active under its lock gets neither a contribution nor wagering', async () => {
    const { db, statements } = world({ lockedActive: false })
    await updateBonusWagering(USER, TENANT, 20, 'casino', 'g1', 'bonus', db, { betRef: 'casino:gap:b1' })
    assert.equal(contributionInserts(statements).length, 0)
    assert.equal(wageringWrites(statements).length, 0)
  })

  test('a player with no card the stake counts toward opens no transaction and locks nothing', async () => {
    const { db, statements } = world({ cards: [] })
    await updateBonusWagering(USER, TENANT, 20, 'casino', 'g1', 'bonus', db, { betRef: 'casino:gap:b1' })
    assert.deepEqual(flat(statements).filter((s) => !s.startsWith('select "bonus_awards"')), [], flat(statements).join(' | '))
  })
})

describe('3. atomic increment, completion once', () => {
  test('the write is current_wagering + x in SQL, guarded on status active, after the wallet and card locks', async () => {
    const { db, statements } = world()
    await updateBonusWagering(USER, TENANT, 20, 'casino', 'g1', 'bonus', db, { betRef: 'casino:gap:b1' })
    const [write] = wageringWrites(statements)
    assert.match(write.flat, /"current_wagering" = coalesce\("bonus_awards"\."current_wagering", 0\) \+ \$\d+::numeric/, write.flat)
    assert.ok(write.params.includes('20.00'), 'the increment is the stake, not a value computed from an earlier read')
    assert.ok(!write.params.includes('70') && !write.params.includes(70), 'no absolute wagering computed in JS')
    assert.match(write.flat, /where \("bonus_awards"\."id" = \$\d+ and "bonus_awards"\."status" = \$\d+\)/)
    assert.ok(write.params.includes('active'))
    assert.match(write.flat, / returning /)
    const order = ['begin', 'from "wallets"', 'for update', 'insert into "bonus_wagering_contributions"', 'update "bonus_awards"']
    const at = (needle: string, from = 0) => flat(statements).findIndex((s, i) => i >= from && s.includes(needle))
    let i = 0
    for (const needle of order) {
      const next = at(needle, i)
      assert.ok(next >= i, `"${needle}" is out of order: ${flat(statements).join(' | ')}`)
      i = next
    }
  })

  test('the card completes in the same statement; the bonus is released only when it returned completed', async () => {
    const done = world({ written: 'completed' })
    await updateBonusWagering(USER, TENANT, 50, 'casino', 'g1', 'bonus', done.db, { betRef: 'casino:gap:b2' })
    const [write] = wageringWrites(done.statements)
    assert.match(write.flat, /"status" = case when coalesce\("bonus_awards"\."wagering_req", 0\) > 0 and/)
    assert.ok(write.params.includes('completed'))
    assert.equal(released(done.statements), true, 'the completed card was not released')

    const notYet = world({ written: 'active' })
    await updateBonusWagering(USER, TENANT, 20, 'casino', 'g1', 'bonus', notYet.db, { betRef: 'casino:gap:b3' })
    assert.equal(released(notYet.statements), false)

    const gone = world({ written: null })
    await updateBonusWagering(USER, TENANT, 50, 'casino', 'g1', 'bonus', gone.db, { betRef: 'casino:gap:b4' })
    assert.equal(released(gone.statements), false, 'a card the guarded update did not match was released')
  })

  test('a failing release leaves the counted wagering in place (it runs in its own savepoint)', async () => {
    const fake = sqlFake([
      { match: has('select', 'from "bonus_awards"', 'inner join "bonus_campaigns"', '"current_wagering"', '"rules_json"'), rows: [card()] },
      { match: has('select', 'from "wallets"', 'for update'), rows: [{ id: 900 }] },
      { match: (s) => s.flat.startsWith('select') && s.flat.includes('for update'), rows: [{ id: 41 }] },
      { match: has('insert into "bonus_wagering_contributions"'), rows: [{ id: 1 }] },
      { match: (s) => s.flat.startsWith('update "bonus_awards"') && s.flat.includes('coalesce('), rows: [{ id: 41, current_wagering: '100', wagering_req: '100', status: 'completed' }] },
      { match: has('"completed_at"'), rows: () => { throw new Error('release failed') } },
    ])
    await updateBonusWagering(USER, TENANT, 50, 'casino', 'g1', 'bonus', fake.db, { betRef: 'casino:gap:b5' })
    const marks = flat(fake.statements)
    assert.ok(marks.includes('rollback to savepoint'), marks.join(' | '))
    assert.ok(marks.includes('commit'), 'the wagering transaction was rolled back with the release')
  })
})

describe('4. a bet placed before a card was activated', () => {
  for (const wallet of ['bonus', 'main'] as const) {
    test(`does not count toward a ${wallet} card; one placed after it does`, async () => {
      const kind = wallet === 'main' ? { wagering_wallet: 'main' } : {}
      const walletType = wallet === 'main' ? 'cash' : 'bonus'
      const early = world({ cards: [card(kind)] })
      await updateBonusWagering(USER, TENANT, 20, 'casino', 'g1', walletType, early.db, { betRef: 'casino:gap:e', placedAt: '2026-12-12T09:59:59.000Z' })
      assert.equal(wageringWrites(early.statements).length, 0)
      const late = world({ cards: [card(kind)] })
      await updateBonusWagering(USER, TENANT, 20, 'casino', 'g1', walletType, late.db, { betRef: 'casino:gap:l', placedAt: '2026-12-12T10:00:01.000Z' })
      assert.equal(wageringWrites(late.statements).length, 1)
    })
  }
})

describe('2. reversing a bet', () => {
  function reverseWorld(opts: { contributions?: Record<string, unknown>[]; lockedActive?: boolean; claimed?: boolean } = {}) {
    const { lockedActive = true, claimed = true } = opts
    return sqlFake([
      {
        match: has('select', 'from "bonus_wagering_contributions"', 'inner join "bonus_awards"'),
        rows: opts.contributions ?? [{ award_id: 41, bet_ref: 'sports:s1' }],
      },
      { match: has('select', 'from "wallets"', 'for update'), rows: [{ id: 900 }] },
      { match: (s) => s.flat.startsWith('select') && s.flat.includes('from "bonus_awards"') && s.flat.includes('for update'), rows: lockedActive ? [{ id: 41 }] : [] },
      { match: has('update "bonus_wagering_contributions"', '"reversed_at" is null'), rows: claimed ? [{ amount: '20.00' }] : [] },
      { match: has('update "bonus_awards"'), rows: [{ id: 41 }] },
    ])
  }
  const subtracts = (st: Statement[]) => st.filter((s) => s.flat.startsWith('update "bonus_awards"'))

  test('an active card: the contribution is marked reversed and its amount is subtracted, floored at 0', async () => {
    const { db, statements } = reverseWorld()
    await reverseBonusWagering(db, { userId: USER, tenant: TENANT, betRef: 'sports:s1' })
    const mark = statements.find((s) => s.flat.startsWith('update "bonus_wagering_contributions"'))
    assert.ok(mark, 'the contribution was not marked reversed')
    assert.match(mark!.flat, /"reversed_at" = \$/)
    const [sub] = subtracts(statements)
    assert.ok(sub, 'nothing was subtracted')
    assert.match(sub.flat, /greatest\(coalesce\("bonus_awards"\."current_wagering", 0\) - \$\d+::numeric, 0\)/)
    assert.ok(sub.params.includes('20.00') && sub.params.includes('active'))
    assert.ok(flat(statements).indexOf('begin') < statements.indexOf(mark!), 'the reversal runs in a transaction')
  })

  test('a card no longer active (completed and paid, expired) keeps its wagering', async () => {
    const { db, statements } = reverseWorld({ lockedActive: false })
    await reverseBonusWagering(db, { userId: USER, tenant: TENANT, betRef: 'sports:s1' })
    assert.equal(subtracts(statements).length, 0)
    assert.equal(statements.filter((s) => s.flat.startsWith('update "bonus_wagering_contributions"')).length, 0)
  })

  test('a bet with nothing recorded (or already reversed) changes nothing', async () => {
    const none = reverseWorld({ contributions: [] })
    await reverseBonusWagering(none.db, { userId: USER, tenant: TENANT, betRef: 'sports:s1' })
    assert.deepEqual(flat(none.statements).filter((s) => !s.startsWith('select') && s !== 'begin' && s !== 'commit'), [])
    const raced = reverseWorld({ claimed: false })
    await reverseBonusWagering(raced.db, { userId: USER, tenant: TENANT, betRef: 'sports:s1' })
    assert.equal(subtracts(raced.statements).length, 0, 'a contribution another reversal claimed was subtracted twice')
  })

  test('a PGA round reverses every growth: the read matches the bet_ref prefix', async () => {
    const { db, statements } = reverseWorld({ contributions: [{ award_id: 41, bet_ref: 'casino:pga:r1:t1' }, { award_id: 41, bet_ref: 'casino:pga:r1:t2' }] })
    const found = await reverseBonusWagering(db, { userId: USER, tenant: TENANT, betRefPrefix: 'casino:pga:r1:' })
    assert.equal(found, 2, 'it reports the contributions it found (0 for a bet counted before 0027)')
    const read = statements.find((s) => s.flat.startsWith('select'))!
    assert.match(read.flat, /left\("bonus_wagering_contributions"\."bet_ref", \$\d+\) = \$\d+/)
    assert.equal(subtracts(statements).length, 2)
  })

  test('never throws: a failed reversal must not block the result correction', async () => {
    const broken = sqlFake([{ match: () => true, rows: () => { throw new Error('db down') } }])
    assert.equal(await reverseBonusWagering(broken.db, { userId: USER, tenant: TENANT, betRef: 'sports:s1' }), 0)
  })

  test("inside the caller's transaction even the read runs in a savepoint, so a failure leaves that transaction usable", async () => {
    const broken = sqlFake([{ match: () => true, rows: () => { throw new Error('relation does not exist') } }])
    await reverseBonusWagering(broken.tx, { userId: USER, tenant: TENANT, betRef: 'sports:s1' })
    assert.deepEqual(flat(broken.statements).filter((s) => !s.startsWith('select')), ['savepoint', 'rollback to savepoint'])
  })
})
