/**
 * The dashboard's GGR is cash + bonus and its NGR cash only (owner 2026-12-14), on the isolated QA database
 * (tmp/domain-visibility-integration-fixtures.ts); every test runs in a transaction that is rolled back.
 *
 * A bonus bet is a casino round played from the bonus or referral-bonus wallet, or a matka bet from the bonus
 * wallet. The card, today's sparkline point and the card's drill-down all come to the same figure.
 *
 * Run: node --env-file=admin-backend/.env <scratchpad>/qa-run.mjs --fixture src/services/__tests__/dashboardBonusGgr.integration.test.ts
 */
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t } from '../../../../tmp/domain-visibility-integration-fixtures.js'
const guard = isolateDatabase()
const { db, pool } = await import('../../db/client.js')
const { getDashboardKPIs, getDashboardTrends } = await import('../dashboardService.js')
const { getDashboardDrilldown } = await import('../dashboardDrilldownService.js')
const { createMatkaDb } = await import('../../repos/matka/matkaRepo.js')
const { closeRedisEmitter } = await import('../../realtime/redisPubsub.js')
test.before(() => guard(pool))
test.after(async () => { await closeRedisEmitter().catch(() => {}); await pool.end() })
test.afterEach(() => mock.restoreAll())

const near = (actual: number, expected: number, what: string) => assert.ok(Math.abs(actual - expected) < 0.01, `${what}: ${actual} != ${expected}`)

/**
 * Cash: a casino round +150 and a matka bet +40 (190). Bonus: a bonus-wallet round +100, a referral-bonus round -30,
 * matka bonus bets +60 and -80 (50). Open bets count nothing.
 */
async function bets(tx: any) {
  const f = await fixture(tx)
  const player = await f.player()
  const [provider] = await tx.insert(t.casinoApiProviders).values({ key: 'qa-' + randomUUID(), name: 'Dashboard QA Provider' }).returning()
  const [vendor] = await tx.insert(t.casinoVendors).values({ name: 'Dashboard QA Vendor', slug: 'qa-' + randomUUID() }).returning()
  const [game] = await tx.insert(t.casinoGames).values({ apiProviderId: provider.id, vendorId: vendor.id, mainCategory: 'slots', externalId: randomUUID(), name: 'QA Game', slug: randomUUID() }).returning()
  const round = (stake: string, payout: string, status: string, walletType: string) => ({
    tenant: f.tenant, whitelabelId: f.tenant, userId: player.id, gameId: game.id, providerId: provider.id, vendorId: vendor.id,
    vendorName: 'Dashboard QA Vendor', stake, payout, winAmount: payout, status, walletType, currency: 'INR',
  })
  await tx.insert(t.casinoBets).values([
    round('200', '50', 'won', 'cash'), round('100', '0', 'lost', 'bonus'), round('50', '80', 'won', 'referralBonus'), round('70', '0', 'pending', 'bonus'),
  ])
  routeDbToTransaction(mock, db, tx)
  const market = await createMatkaDb({
    name: 'Dashboard QA ' + randomUUID().slice(0, 8), code: 'dash-qa-' + randomUUID().slice(0, 8), timezone: 'Asia/Kolkata', status: 'active',
    schedule: { openTime: '10:00', closeTime: '23:00', daysOfWeek: [0, 1, 2, 3, 4, 5, 6] }, settings: { matkaType: 'worli' }, limits: { minBet: 10, maxBet: 10000 }, visibility: {},
  } as any, f.tenant)
  const matka = (betAmount: string, status: string, walletType: string, actualWin: string | null = null) => ({
    tenant: f.tenant, whitelabelId: f.tenant, userId: player.id, matkaId: market.id, matkaType: 'worli', marketName: market.name, marketSession: 'open',
    bidType: 'SINGLE', betNumbers: '5', betAmount, payoutMultiplier: '9', potentialWin: String(Number(betAmount) * 9), status, currency: 'INR', walletType, actualWin,
  })
  await tx.insert(t.matkaBets).values([
    matka('40', 'lost', 'cash'), matka('60', 'lost', 'bonus'), matka('10', 'won', 'bonus', '90'), matka('25', 'pending', 'bonus'),
  ])
  return f
}

const today = () => ({ dateFrom: new Date(Date.now() - 3600_000).toISOString(), dateTo: new Date(Date.now() + 60_000).toISOString() })

test('the GGR card is cash + bonus, NGR the cash part; the product lines and the bonus line add up to GGR', async () => {
  await rollback(db, async (tx) => {
    const f = await bets(tx)
    const kpis: any = await getDashboardKPIs(f.tenant, f.tenant, today())
    near(kpis.ggr, 240, 'GGR = cash 190 + bonus 50')
    near(kpis.ngr, 190, 'NGR = the cash GGR')
    near(kpis.bonusGGR, 50, 'the bonus part')
    near(kpis.casinoGGR, 150, 'casino line: cash only')
    near(kpis.matkaGGR, 40, 'matka line: cash only')
    near(kpis.sportsGGR + kpis.casinoGGR + kpis.matkaGGR + kpis.bonusGGR, kpis.ggr, 'the lines add up to GGR')
  })
})

test('today\'s sparkline point carries the same GGR and NGR', async () => {
  await rollback(db, async (tx) => {
    const f = await bets(tx)
    const points: any[] = await getDashboardTrends(f.tenant, f.tenant, today())
    const ggr = points.reduce((sum, point) => sum + point.ggr, 0)
    const ngr = points.reduce((sum, point) => sum + point.ngr, 0)
    near(ggr, 240, 'Σ GGR points')
    near(ngr, 190, 'Σ NGR points')
  })
})

test('GGR by player, NGR, Bonus bets and Gross revenue open lists that add up to their figures', async () => {
  await rollback(db, async (tx) => {
    const f = await bets(tx)
    const period = today()
    const sum = async (kind: string, key: string) => {
      const result = await getDashboardDrilldown({ tenant: f.tenant }, { kind, ...period, limit: 100, offset: 0 })
      const index = result.columns.findIndex((column) => column.key === key)
      assert.ok(index >= 0, `${kind} has a ${key} column`)
      return { result, total: result.rows.reduce((acc, row) => acc + Number(row.cells[index] ?? 0), 0) }
    }
    near((await sum('ggr_players', 'ggr')).total, 240, 'GGR by player')
    const ngr = await sum('net_ggr', 'amount')
    near(ngr.total, 190, 'NGR parts')
    assert.equal(ngr.result.title, 'NGR')
    near((await sum('gross_revenue', 'amount')).total, 240, 'Gross revenue = GGR + commission (none here)')
    const bonus = await sum('bonus_ggr', 'amount')
    near(bonus.total, 50, 'Bonus bets: GGR less NGR')
    assert.equal(bonus.result.title, 'Bonus bets')
  })
})

test('an agent\'s dashboard counts only its own players\' bonus bets', async () => {
  await rollback(db, async (tx) => {
    const f = await fixture(tx)
    const agent = await f.agent('COMMISSION')
    const own = await f.player('COMMISSION_AGENT_PLAYER', agent)
    const other = await f.player()
    const [provider] = await tx.insert(t.casinoApiProviders).values({ key: 'qa-' + randomUUID(), name: 'Dashboard QA Provider' }).returning()
    const [vendor] = await tx.insert(t.casinoVendors).values({ name: 'Dashboard QA Vendor', slug: 'qa-' + randomUUID() }).returning()
    const [game] = await tx.insert(t.casinoGames).values({ apiProviderId: provider.id, vendorId: vendor.id, mainCategory: 'slots', externalId: randomUUID(), name: 'QA Game', slug: randomUUID() }).returning()
    const round = (userId: number, stake: string, walletType: string) => ({
      tenant: f.tenant, whitelabelId: f.tenant, userId, gameId: game.id, providerId: provider.id, vendorId: vendor.id,
      vendorName: 'Dashboard QA Vendor', stake, payout: '0', winAmount: '0', status: 'lost', walletType, currency: 'INR',
    })
    await tx.insert(t.casinoBets).values([round(own.id, '30', 'cash'), round(own.id, '20', 'bonus'), round(other.id, '500', 'bonus')])
    routeDbToTransaction(mock, db, tx)
    const { getAgentDashboardKPIs } = await import('../agentDashboardKPIs.js')
    const kpis: any = await getAgentDashboardKPIs({ tenant: f.tenant, whitelabelId: f.tenant, agentId: agent.id }, today())
    near(kpis.bonusGGR, 20, 'the agent\'s player\'s bonus round only')
    near(kpis.ggr, 50, 'GGR = cash 30 + bonus 20')
    near(kpis.ngr, 30, 'NGR = cash 30')
  })
})
