/**
 * Weekly Losing referral rewards (owner 2026-12-14), end to end on the isolated QA database
 * (tmp/domain-visibility-integration-fixtures.ts); every test runs in a transaction that is rolled back.
 *
 * The job runs as of Wednesday 2026-12-16 10:00 IST, so it looks at two completed weeks: W1 = 7-14 Dec (the newest,
 * which waits on open bets) and W2 = 30 Nov-7 Dec (the oldest, which pays on what has settled).
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/services/referrals/__tests__/weeklyLosing.integration.test.ts
 */
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../../../db/client.js')
const { runReferralWeeklyLosing } = await import('../weeklyLosingService.js')
const { referralsMutationResolvers: M } = await import('../../../domains/referrals/resolvers/mutations.js')
test.before(() => guard(pool))
test.after(async () => { await pool.end() })
test.afterEach(() => mock.restoreAll())

const NOW = new Date('2026-12-16T04:30:00Z') // Wednesday 2026-12-16 10:00 IST
const IN_W1 = new Date('2026-12-10T06:30:00Z') // Thursday 10 Dec 12:00 IST
const IN_W2 = new Date('2026-12-03T06:30:00Z') // Thursday 3 Dec 12:00 IST
const RULE_MADE = new Date('2026-11-25T00:00:00Z')

async function world(tx: any, modes: string[], rules: Array<{ ruleType: string; percent: number; payoutType?: string; createdAt?: Date }>) {
  const f = await fixture(tx)
  const [program] = await tx.insert(t.referralPrograms).values({ tenant: f.tenant, name: 'Losing QA', enabledModes: modes, maxDepth: 1 }).returning()
  for (const rule of rules) {
    await tx.insert(t.referralRules).values({
      programId: program.id, tenant: f.tenant, ruleType: rule.ruleType, fixedAmounts: { 1: rule.percent },
      payoutType: rule.payoutType ?? 'CASH', isActive: true, createdAt: rule.createdAt ?? RULE_MADE,
    })
  }
  const referrer = await f.player()
  const referee = await f.player()
  await tx.insert(t.referralAttributions).values({ tenant: f.tenant, referrerId: referrer.id, refereeId: referee.id, tier: 1, status: 'confirmed' })

  const key = randomUUID()
  const [provider] = await tx.insert(t.casinoApiProviders).values({ key: 'losing-' + key, name: 'Losing QA Provider' }).returning()
  const [vendor] = await tx.insert(t.casinoVendors).values({ name: 'Losing QA Vendor', slug: key }).returning()
  const [game] = await tx.insert(t.casinoGames).values({ apiProviderId: provider.id, vendorId: vendor.id, externalId: key, slug: key, name: 'Losing QA Game', mainCategory: 'casino' }).returning()
  const [sport] = await tx.insert(t.sportsTable).values({ sportCode: key, key, name: 'Losing QA Cricket' }).returning()
  const [league] = await tx.insert(t.sportsLeaguesTable).values({ sportId: sport.id, leagueCode: key, key, name: 'Losing QA League' }).returning()
  const [event] = await tx.insert(t.sportsEventsTable).values({ leagueId: league.id, eventCode: key, key, name: 'Losing QA Event' }).returning()
  const [market] = await tx.insert(t.sportsMarketsTable).values({ eventId: event.id, marketCode: key, name: 'Losing QA Market', type: 'exchange' }).returning()
  const [runner] = await tx.insert(t.sportsRunnersTable).values({ marketId: market.id, selectionCode: key, name: 'Losing QA Runner' }).returning()

  /** A casino bet of the referee: pl < 0 lost, > 0 won (stake 1,000 either way), or open. */
  async function casino(at: Date, pl: number | 'open', walletType = 'cash') {
    const stake = 1000
    await tx.insert(t.casinoBets).values({
      tenant: f.tenant, whitelabelId: f.tenant, userId: referee.id, gameId: game.id, vendorId: vendor.id, vendorName: 'Losing QA Vendor',
      stake: String(stake), payout: pl === 'open' ? null : String(stake + pl), status: pl === 'open' ? 'active' : pl < 0 ? 'lost' : 'won',
      walletType, currency: 'INR', createdAt: at, settledAt: pl === 'open' ? null : at,
    })
  }
  /** A sports bet of the referee with this P/L, or open (matched). */
  async function sports(at: Date, pl: number | 'open') {
    await tx.insert(t.sportsBets).values({
      tenant: f.tenant, whitelabelId: f.tenant, userId: referee.id, sportId: sport.id, leagueId: league.id, eventId: event.id,
      marketId: market.id, runnerId: runner.id, selectionId: key, side: 'back', price: '2', size: '500', stake: '500', liability: '500',
      status: pl === 'open' ? 'matched' : pl < 0 ? 'lost' : 'won', pl: pl === 'open' ? null : String(pl), currency: 'INR',
      createdAt: at, settledAt: pl === 'open' ? null : at,
    })
  }
  const earnings = async () => (await tx.select().from(t.referralEarnings).where(eq(t.referralEarnings.tenant, f.tenant)))
    .map((e: any) => ({ ruleType: e.ruleType, amount: Number(e.netAmount), week: e.eventData.periodFrom, referrerId: e.referrerId, refereeId: e.refereeId }))
    .sort((a: any, b: any) => `${a.week}${a.ruleType}`.localeCompare(`${b.week}${b.ruleType}`))
  const referralBalance = async (userId: number) =>
    Number((await tx.select({ v: t.wallets.referralBalance }).from(t.wallets).where(eq(t.wallets.userId, userId)))[0].v)
  const run = () => runReferralWeeklyLosing({ now: NOW, tenant: f.tenant })
  return { f, referrer, referee, casino, sports, earnings, referralBalance, run }
}

const W1 = '2026-12-06T18:30:00.000Z'
const W2 = '2026-11-29T18:30:00.000Z'

test('Total Losing nets casino and sports: lost 1,000 at casino, won 400 at sports, 10% of 600 = 60, paid to the referral balance once', async () => {
  await rollback(db, async (tx) => {
    const w = await world(tx, ['TOTAL_LOSING'], [{ ruleType: 'TOTAL_LOSING', percent: 10 }])
    await w.casino(IN_W1, -1000)
    await w.sports(IN_W1, 400)
    routeDbToTransaction(mock, db, tx)

    const first = await w.run()
    assert.equal(first.paid, 1)
    assert.deepEqual(await w.earnings(), [{ ruleType: 'TOTAL_LOSING', amount: 60, week: W1, referrerId: w.referrer.id, refereeId: w.referee.id }])
    assert.equal(await w.referralBalance(w.referrer.id), 60)

    const again = await w.run()
    assert.equal(again.paid, 0, 'a second run pays nothing more')
    assert.equal((await w.earnings()).length, 1)
    assert.equal(await w.referralBalance(w.referrer.id), 60)
  })
})

test('Casino and Sports Losing pay separately: casino 10% of 1,000 = 100; sports won, so nothing', async () => {
  await rollback(db, async (tx) => {
    const w = await world(tx, ['CASINO_LOSING', 'SPORTS_LOSING'], [
      { ruleType: 'CASINO_LOSING', percent: 10 },
      { ruleType: 'SPORTS_LOSING', percent: 5 },
    ])
    await w.casino(IN_W1, -1000)
    await w.sports(IN_W1, 400)
    await w.sports(IN_W2, -200)
    routeDbToTransaction(mock, db, tx)

    await w.run()
    assert.deepEqual((await w.earnings()).map((e: any) => [e.week, e.ruleType, e.amount]), [
      [W2, 'SPORTS_LOSING', 10],
      [W1, 'CASINO_LOSING', 100],
    ])
    assert.equal(await w.referralBalance(w.referrer.id), 110)
  })
})

test('a week with bets still open waits; the oldest week pays on what has settled; open bets of another product do not hold a rule back', async () => {
  await rollback(db, async (tx) => {
    const w = await world(tx, ['CASINO_LOSING', 'SPORTS_LOSING'], [
      { ruleType: 'CASINO_LOSING', percent: 10 },
      { ruleType: 'SPORTS_LOSING', percent: 10 },
    ])
    await w.sports(IN_W1, -500)
    await w.sports(IN_W1, 'open')
    await w.casino(IN_W1, -300)
    await w.sports(IN_W2, -800)
    await w.sports(IN_W2, 'open')
    routeDbToTransaction(mock, db, tx)

    const stats = await w.run()
    assert.equal(stats.deferred, 1, 'W1 sports waits for its open bet')
    assert.deepEqual((await w.earnings()).map((e: any) => [e.week, e.ruleType, e.amount]), [
      [W2, 'SPORTS_LOSING', 80],
      [W1, 'CASINO_LOSING', 30],
    ])
  })
})

test('bonus-wallet casino play is not counted; a rule made after a week does not pay it back', async () => {
  await rollback(db, async (tx) => {
    const w = await world(tx, ['CASINO_LOSING'], [{ ruleType: 'CASINO_LOSING', percent: 10, createdAt: new Date('2026-12-08T00:00:00Z') }])
    await w.casino(IN_W1, -1000, 'bonus')
    await w.casino(IN_W1, -200)
    await w.casino(IN_W2, -5000)
    routeDbToTransaction(mock, db, tx)

    await w.run()
    assert.deepEqual((await w.earnings()).map((e: any) => [e.week, e.ruleType, e.amount]), [[W1, 'CASINO_LOSING', 20]])
  })
})

test('nothing is paid while the mode is off, and a credit player referrer earns nothing', async () => {
  await rollback(db, async (tx) => {
    const off = await world(tx, ['SIGNUP_CPA'], [{ ruleType: 'TOTAL_LOSING', percent: 10 }])
    await off.casino(IN_W1, -1000)
    const credit = await world(tx, ['TOTAL_LOSING'], [{ ruleType: 'TOTAL_LOSING', percent: 10 }])
    await tx.update(t.users).set({ playerType: 'AGENT_CREDIT' }).where(eq(t.users.id, credit.referrer.id))
    await credit.casino(IN_W1, -1000)
    routeDbToTransaction(mock, db, tx)

    assert.equal((await off.run()).paid, 0)
    assert.deepEqual(await off.earnings(), [])
    const stats = await credit.run()
    assert.equal(stats.creditSkipped, 1)
    assert.deepEqual(await credit.earnings(), [])
  })
})

const admin = (tenant: string) => ({ tenant, whitelabel: { id: tenant }, user: { sub: '1', roles: ['Whitelabel Admin'] }, permissions: [{ domain: 'all', actions: ['*'] }] })

test('the program refuses Total Losing together with Casino or Sports Losing; a losing rule needs a 0-100 percentage', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    routeDbToTransaction(mock, db, tx)
    const bad = await M.upsertReferralProgram(undefined, { input: { name: 'Losing QA', enabledModes: ['TOTAL_LOSING', 'CASINO_LOSING'], maxDepth: 1 } }, admin(f.tenant))
    assert.equal(bad.success, false)
    assert.match(bad.message, /Total Losing cannot be on together with Casino Losing or Sports Losing/)
    const good = await M.upsertReferralProgram(undefined, { input: { name: 'Losing QA', enabledModes: ['CASINO_LOSING', 'SPORTS_LOSING'], maxDepth: 1 } }, admin(f.tenant))
    assert.equal(good.success, true, good.message)
    assert.deepEqual(good.program.enabledModes, ['CASINO_LOSING', 'SPORTS_LOSING'])

    const tooMuch = await M.upsertReferralRules(undefined, { input: { ruleType: 'CASINO_LOSING', fixedAmounts: { 1: 120 }, payoutType: 'CASH', isActive: true } }, admin(f.tenant))
    assert.equal(tooMuch.success, false)
    assert.match(tooMuch.message, /between 0 and 100/)
    const saved = await M.upsertReferralRules(undefined, { input: { ruleType: 'CASINO_LOSING', fixedAmounts: { 1: 7.5 }, payoutType: 'BONUS', isActive: true } }, admin(f.tenant))
    assert.equal(saved.success, true, saved.message)
    assert.equal(saved.rule.ruleType, 'CASINO_LOSING')
    assert.deepEqual(saved.rule.fixedAmounts, { 1: 7.5 })
  })
})
