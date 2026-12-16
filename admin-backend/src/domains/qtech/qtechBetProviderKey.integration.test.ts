import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { eq, fixture, isolateDatabase, rollback, routeDbToTransaction, t } from '../../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../../db/client.js')
const { betsQueryResolvers } = await import('../bets/resolvers/queries.js')
const { playersQueryResolvers } = await import('../players/resolvers/queries.js')
const { qtechGameNames } = await import('./resolvers/index.js')
test.before(() => guard(pool))
test.after(async () => { await pool.end() })
test.afterEach(() => mock.restoreAll())

// A casino bet row says which provider it came from (spec 2026-12-08), so the admin can offer
// "QTech Detail" on QTech bets only. On the isolated QA database; every test is rolled back.

const QT = 'qtechcasino'
const uid = () => randomUUID().slice(0, 8)

async function provider(tx: any, key: string) {
  await tx.insert(t.casinoApiProviders).values({ key, name: key }).onConflictDoNothing()
  return (await tx.select().from(t.casinoApiProviders).where(eq(t.casinoApiProviders.key, key)))[0]
}

/** A game of `providerRow` and one settled bet on it by `player`. */
async function betOn(tx: any, tenant: string, player: any, providerRow: any, externalId: string, roundId: string) {
  const tag = uid()
  const [vendor] = await tx.insert(t.casinoVendors).values({ name: 'QA Vendor ' + tag, slug: 'qa-vendor-' + tag }).returning()
  const [game] = await tx.insert(t.casinoGames).values({
    apiProviderId: providerRow.id, vendorId: vendor.id, mainCategory: 'slots', externalId, name: 'QA Game ' + externalId, slug: 'qa-game-' + tag,
  }).returning()
  const [bet] = await tx.insert(t.casinoBets).values({
    tenant, whitelabelId: tenant, userId: player.id, gameId: game.id, gameName: game.name, providerId: providerRow.id,
    vendorId: vendor.id, vendorName: vendor.name, stake: '10.00', payout: '0.00', winAmount: '0.00', netAmount: '-10.00',
    status: 'lost', gameRoundId: roundId, transactionId: 'txn-' + tag, settledAt: new Date(), currency: 'INR',
  }).returning()
  return { bet, game }
}

const admin = (tenant: string) => ({
  tenant, whitelabel: { id: tenant }, user: { sub: 'qa-provider-key', type: 'admin', roles: [] }, permissions: [{ domain: 'all', actions: ['*'] }],
})

test('the Bet List and the profile Bets tab name the provider of each casino bet', async () => {
  await rollback(db, async (tx) => {
    routeDbToTransaction(mock, db, tx)
    const fx = await fixture(tx)
    const player = await fx.player()
    const qt = await provider(tx, QT)
    const other = await provider(tx, 'qa-other-' + uid())
    const qtBet = await betOn(tx, fx.tenant, player, qt, 'QA-' + uid(), 'qt-round-1')
    const otherBet = await betOn(tx, fx.tenant, player, other, 'QA-' + uid(), 'other-round-1')
    const ctx = admin(fx.tenant)

    for (const domain of ['CASINO', 'ALL'] as const) {
      const page = await betsQueryResolvers.betsPage(null, { domain, offset: 0, limit: 50 }, ctx)
      const byId = new Map<string, any>(page.items.map((row: any) => [row.id, row]))
      assert.equal(byId.get(qtBet.bet.id)?.providerKey, QT, domain)
      assert.equal(byId.get(qtBet.bet.id)?.providerCode, null, `${domain}: providerCode stays GMAG's vendor code`)
      assert.equal(byId.get(otherBet.bet.id)?.providerKey, other.key, domain)
    }

    const tab = await playersQueryResolvers.playerBets(null, { playerId: String(player.id), filter: { product: 'casino', limit: 50, offset: 0 } }, ctx)
    const rows = new Map<string, any>(tab.items.map((row: any) => [row.id, row]))
    assert.equal(rows.get(qtBet.bet.id)?.providerKey, QT)
    assert.equal(rows.get(qtBet.bet.id)?.gameRoundId, 'qt-round-1')
    assert.equal(rows.get(otherBet.bet.id)?.providerKey, other.key)
  })
})

test("a QT game id resolves to the catalogue name of the QTech provider's game only", async () => {
  await rollback(db, async (tx) => {
    routeDbToTransaction(mock, db, tx)
    const fx = await fixture(tx)
    const player = await fx.player()
    const qt = await provider(tx, QT)
    const other = await provider(tx, 'qa-other-' + uid())
    const shared = 'QA-' + uid()
    const qtBet = await betOn(tx, fx.tenant, player, qt, shared, 'r1')
    await betOn(tx, fx.tenant, player, other, shared, 'r2') // the same external id under another provider

    const names = await qtechGameNames([shared, 'QA-unknown-' + uid()])
    assert.deepEqual([...names], [[shared, qtBet.game.name]])
    assert.equal((await qtechGameNames([])).size, 0)
  })
})
