/**
 * Bonus wagering accounting for sports (owner approved 2026-12-12), against real Postgres.
 *
 * A settled cash stake counts toward the player's active main-wallet card once per bet (bonus_wagering_contributions,
 * bet_ref 'sports:<bet id>'): a repeated wagering hook for the same bet counts nothing more. A result rollback takes the
 * stake back off a card that is still active (the row is marked reversed), so the re-declared result counts it once
 * again. A card that completed (and paid) keeps its wagering and the rollback still goes through.
 *
 * Runs against the isolated QA database (tmp/domain-visibility-integration-fixtures.ts), inside a transaction that is
 * always rolled back.
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/services/sports/__tests__/sportsBonusWagering.integration.test.ts
 */
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../../../db/client.js')
const { settleSportsBetsForResult, reverseSportsBetSettlements } = await import('../sportsSettlementService.js')
const { updateBonusWagering } = await import('@shared/services/bonusService.js')
const { bonusWageringContributions } = await import('@shared/db/schema.js')
const { closeRedisEmitter } = await import('../../../realtime/redisPubsub.js')
test.before(() => guard(pool))
test.after(async () => { await closeRedisEmitter(); await pool.end() })
test.afterEach(() => mock.restoreAll())

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000)

async function sportsMarket(tx: any) {
  const code = 'bw-' + randomUUID()
  const [sport] = await tx.insert(t.sportsTable).values({ sportCode: code, key: code, name: 'Wagering QA sport' }).returning()
  const [league] = await tx.insert(t.sportsLeaguesTable).values({ sportId: sport.id, leagueCode: code, key: code, name: 'Wagering QA league' }).returning()
  const [event] = await tx.insert(t.sportsEventsTable).values({ leagueId: league.id, eventCode: code, key: code, name: 'Wagering QA event' }).returning()
  const [market] = await tx.insert(t.sportsMarketsTable).values({ eventId: event.id, marketCode: code, name: 'Match Odds', type: 'match_odds' }).returning()
  const [a] = await tx.insert(t.sportsRunnersTable).values({ marketId: market.id, selectionCode: 'A', name: 'Team A' }).returning()
  const [b] = await tx.insert(t.sportsRunnersTable).values({ marketId: market.id, selectionCode: 'B', name: 'Team B' }).returning()
  return { sport, league, event, market, a, b }
}

async function mainCard(tx: any, tenant: string, userId: number, wageringReq: number) {
  const [campaign] = await tx.insert(t.bonusCampaigns).values({
    tenant, name: 'Sports wagering QA', domain: 'global', type: 'deposit', status: 'active', currency: 'INR',
    distributionType: 'roll_over', releaseType: 'total_bonus_wallet', amountType: 'fixed', wagering: '1',
    wageringWallet: 'main', rulesJson: {},
  }).returning()
  const [card] = await tx.insert(t.bonusAwards).values({
    campaignId: campaign.id, userId, domain: 'global', type: 'deposit', amount: '50', currency: 'INR', status: 'active',
    wageringReq: String(wageringReq), currentWagering: '0', distributionType: 'roll_over', wageringWallet: 'main',
    activatedAt: minutesAgo(60),
  }).returning()
  return card
}

test('a sports stake counts once per bet; a rollback takes it back off an active card; re-declared counts once again', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    await tx.update(t.wallets).set({ cash: '1000', exposure: '0' }).where(eq(t.wallets.userId, player.id))
    const card = await mainCard(tx, f.tenant, player.id, 1000)
    const m = await sportsMarket(tx)
    const [bet] = await tx.insert(t.sportsBets).values({
      tenant: f.tenant, whitelabelId: f.tenant, userId: player.id, sportId: m.sport.id, leagueId: m.league.id, marketId: m.market.id,
      eventId: m.event.id, runnerId: m.a.id, selectionId: 'A', side: 'back', price: '2', size: '100', stake: '100', liability: '100',
      status: 'matched', matchedAt: new Date(), currency: 'INR',
    }).returning()
    routeDbToTransaction(mock, db, tx)

    const wagering = async () => Number((await tx.select().from(t.bonusAwards).where(eq(t.bonusAwards.id, card.id)))[0].currentWagering)
    const rows = async () => tx.select().from(bonusWageringContributions).where(eq(bonusWageringContributions.awardId, card.id))
    const declare = async (runnerId: string, at: Date) => {
      const [row] = await tx.insert(t.sportsResultsTable).values({
        tenant: f.tenant, whitelabelId: f.tenant, sportId: m.sport.id, leagueId: m.league.id, eventId: m.event.id, marketId: m.market.id,
        marketType: 'exchange', runnerId, declaredBy: 'bw-qa', declaredAt: at,
      }).returning()
      const out = await settleSportsBetsForResult(row.id, m.market.id, m.event.id, 'exchange', { runnerId }, f.tenant, f.tenant)
      assert.deepEqual(out.errors, [])
      return row
    }

    const r1 = await declare(m.a.id, minutesAgo(10))
    assert.equal(await wagering(), 100)
    assert.deepEqual((await rows()).map((r: any) => [r.betRef, r.amount, r.reversedAt]), [[`sports:${bet.id}`, '100.00', null]])

    // The same bet's wagering hook again (a repeated job, a retry): nothing more.
    await updateBonusWagering(player.id, f.tenant, 100, 'sports', undefined, 'cash', undefined, { betRef: `sports:${bet.id}` })
    assert.equal(await wagering(), 100, 'a bet counted twice')

    // Rollback: the card is still active, so the stake comes back off and the row is marked reversed.
    const rev = await reverseSportsBetSettlements(r1.id, m.market.id, m.event.id, f.tenant, f.tenant)
    assert.deepEqual(rev.errors, [])
    assert.equal(await wagering(), 0, 'the rolled-back bet still counts')
    assert.ok((await rows())[0].reversedAt, 'the contribution was not marked reversed')

    // Re-declared (lost this time): the stake counts once again.
    await declare(m.b.id, minutesAgo(5))
    assert.equal(await wagering(), 100)
    const after = await rows()
    assert.equal(after.length, 1)
    assert.equal(after[0].reversedAt, null)
    mock.restoreAll()
  })
})

test('a card the bet completed keeps its wagering and its payment; the rollback is not blocked', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const player = await f.player('REGULAR')
    await tx.update(t.wallets).set({ cash: '1000', exposure: '0' }).where(eq(t.wallets.userId, player.id))
    const card = await mainCard(tx, f.tenant, player.id, 100)
    const m = await sportsMarket(tx)
    await tx.insert(t.sportsBets).values({
      tenant: f.tenant, whitelabelId: f.tenant, userId: player.id, sportId: m.sport.id, leagueId: m.league.id, marketId: m.market.id,
      eventId: m.event.id, runnerId: m.a.id, selectionId: 'A', side: 'back', price: '2', size: '100', stake: '100', liability: '100',
      status: 'matched', matchedAt: new Date(), currency: 'INR',
    }).returning()
    routeDbToTransaction(mock, db, tx)
    const award = async () => (await tx.select().from(t.bonusAwards).where(eq(t.bonusAwards.id, card.id)))[0]

    const [result] = await tx.insert(t.sportsResultsTable).values({
      tenant: f.tenant, whitelabelId: f.tenant, sportId: m.sport.id, leagueId: m.league.id, eventId: m.event.id, marketId: m.market.id,
      marketType: 'exchange', runnerId: m.b.id, declaredBy: 'bw-qa', declaredAt: minutesAgo(10),
    }).returning()
    assert.deepEqual((await settleSportsBetsForResult(result.id, m.market.id, m.event.id, 'exchange', { runnerId: m.b.id }, f.tenant, f.tenant)).errors, [])
    const completed = await award()
    assert.deepEqual([completed.status, Number(completed.currentWagering)], ['completed', 100])
    const [paid] = await tx.select().from(t.wallets).where(eq(t.wallets.userId, player.id))
    assert.equal(Number(paid.cash), 950, 'lost 100, then the 50 bonus paid into cash')

    const rev = await reverseSportsBetSettlements(result.id, m.market.id, m.event.id, f.tenant, f.tenant)
    assert.deepEqual(rev.errors, [])
    const kept = await award()
    assert.deepEqual([kept.status, Number(kept.currentWagering)], ['completed', 100])
    const [after] = await tx.select().from(t.wallets).where(eq(t.wallets.userId, player.id))
    assert.equal(Number(after.cash), 1050, 'the loss came back and the paid bonus stayed')
    mock.restoreAll()
  })
})
