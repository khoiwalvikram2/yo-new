/**
 * CREDIT agents in the Settlement Center (owner 2026-12-13), through the real resolvers on fixture rows.
 *
 * A CREDIT agent's direct parent (the whitelabel admin for a root agent) settles 100% of the game P/L of every player
 * in the agent's subtree since its last POSTED settlement: pendingAmount = −GGR (players lost → negative, FROM_AGENT).
 * Settling posts one agent_settlements row and one history transaction, moves no chips and no wallet, and the next
 * pending is 0. The 0 opening rows migration 0028 posts are left out of every history list. The agent list
 * (AgentListStats.pendingSettlement) and the dashboard Agents tab (owed / owing of the root agents) read the same pending.
 *
 * Tree (one whitelabel; R's allowedDomains are sports only, its subtree bets casino):
 *   R (root CREDIT, opening 0 settlement at O) ── C (CREDIT) ── G (CREDIT)
 *                                              └─ S (CREDIT, sibling of C, opening 0 settlement settled by R)
 *   players: pC (of C), pG (of G)
 * Bets (casino, cash wallet): pC lost 1000 before O; pC lost 500 after O; pG won 300 net (stake 200, payout 500);
 * pG has a bet still open, placed at OPEN: every window ends there.
 *
 * Runs on the isolated QA database (tmp/matka-test-database-2026-10-25.json); every row is written inside a
 * transaction that is rolled back, so nothing is left behind. Run (from admin-backend):
 *   node --env-file-if-exists=.env --test --import tsx src/domains/settlements/__tests__/creditSettlement.integration.test.ts
 */
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { isolateDatabase, rollback, routeDbToTransaction, fixture, t, eq } from '../../../../../tmp/domain-visibility-integration-fixtures.js'

const guard = isolateDatabase()
const { db, pool } = await import('../../../db/client.js')
const { settlementsQueryResolvers } = (await import('../resolvers/queries.js')) as any
const { settlementsMutationResolvers } = (await import('../resolvers/mutations.js')) as any
const { settlementsResolvers } = (await import('../resolvers/index.js')) as any
const { buildAgentsQueryResolvers } = (await import('../../agents/resolvers/queries.js')) as any
const { deriveAgentPermissions } = await import('../../agents/services/AgentPermissionsService.js')
const credit = await import('../services/creditSettlement.js')
const { sql } = await import('drizzle-orm')

test.before(() => guard(pool))
test.after(async () => {
  const { closeRedisEmitter } = await import('../../../realtime/redisPubsub.js').catch(() => ({ closeRedisEmitter: async () => {} }))
  await closeRedisEmitter().catch(() => {})
  await pool.end()
})
test.afterEach(() => mock.restoreAll())

const MIN = 60_000

function adminCtx(tenant: string) {
  return {
    tenant,
    whitelabel: { id: tenant },
    user: { sub: '1', type: 'admin', roles: [] },
    permissions: [
      { domain: 'settlements.center', actions: ['view'] },
      { domain: 'settlements.agent', actions: ['create'] },
    ],
  }
}
function agentCtx(tenant: string, agentId: string) {
  return {
    tenant,
    whitelabel: { id: tenant },
    user: { sub: agentId, type: 'agent', agentId, roles: [], isReadOnly: false },
    permissions: deriveAgentPermissions(['sports', 'casino', 'matka'] as any, 'CREDIT'),
  }
}

async function seed(tx: any) {
  const now = Date.now()
  const A = new Date(now - 60 * MIN)
  const O = new Date(now - 50 * MIN)
  const OPEN = new Date(now - 20 * MIN)
  const f = await fixture(tx)
  const R = await f.agent('CREDIT')
  const C = await f.agent('CREDIT', R)
  const G = await f.agent('CREDIT', C)
  const S = await f.agent('CREDIT', R)
  await tx.insert(t.agentHierarchyClosure).values({ ancestorId: R.id, descendantId: G.id, depth: 2 })
  for (const a of [R, C, G, S]) await tx.update(t.agents).set({ createdAt: A }).where(eq(t.agents.id, a.id))
  await tx.update(t.agents).set({ allowedDomains: ['sports'] }).where(eq(t.agents.id, R.id))
  const pC = await f.player('AGENT_CREDIT', C)
  const pG = await f.player('AGENT_CREDIT', G)
  // Migration 0028's opening rows: R (by the admin) and S (by R).
  await tx.insert(t.agentSettlements).values([
    { agentId: R.id, periodFrom: A, periodTo: O, totalAmount: '0', currency: 'INR', status: 'POSTED', postedAt: O, createdAt: O },
    { agentId: S.id, periodFrom: A, periodTo: O, totalAmount: '0', currency: 'INR', status: 'POSTED', postedAt: O, createdAt: O, settledByAgentId: R.id },
  ])
  const key = randomUUID()
  const [provider] = await tx.insert(t.casinoApiProviders).values({ key: 'credit-qa-' + key, name: 'Credit QA Provider' }).returning()
  const [vendor] = await tx.insert(t.casinoVendors).values({ name: 'Credit QA Vendor', slug: key }).returning()
  const [game] = await tx.insert(t.casinoGames).values({ apiProviderId: provider.id, vendorId: vendor.id, externalId: key, slug: key, name: 'Credit QA Casino', mainCategory: 'casino' }).returning()
  const bet = (userId: number, at: Date, row: Record<string, unknown>) => ({
    tenant: f.tenant, whitelabelId: f.tenant, userId, providerId: provider.id, gameId: game.id, vendorId: vendor.id, vendorName: vendor.name,
    gameName: game.name, currency: 'INR', walletType: 'cash', createdAt: at, settledAt: at, ...row,
  })
  await tx.insert(t.casinoBets).values([
    bet(pC.id, new Date(now - 55 * MIN), { status: 'lost', stake: '1000', payout: '0', winAmount: '0', netAmount: '-1000' }),
    bet(pC.id, new Date(now - 40 * MIN), { status: 'lost', stake: '500', payout: '0', winAmount: '0', netAmount: '-500' }),
    bet(pG.id, new Date(now - 30 * MIN), { status: 'won', stake: '200', payout: '500', winAmount: '500', netAmount: '300' }),
    bet(pG.id, OPEN, { status: 'pending', stake: '50', payout: '0', winAmount: '0', netAmount: '-50', settledAt: null }),
  ])
  return { f, R, C, G, S, pC, pG, A, O, OPEN, bet }
}

async function scenario(check: (s: Awaited<ReturnType<typeof seed>>, tx: any) => Promise<void>) {
  await rollback(db, async (tx) => {
    routeDbToTransaction(mock, db, tx)
    const s = await seed(tx)
    await check(s, tx)
    mock.restoreAll()
  })
}

const settle = (ctx: any, agentId: string, extra: Record<string, unknown> = {}) =>
  settlementsMutationResolvers.settleAgent(null, { input: { agentId, settlementType: 'P_L', direction: 'FROM_AGENT', amount: 0, notes: 'credit qa settle', ...extra } }, ctx)

test('CREDIT pending, settle, history and unsettledPnl through the resolvers', async () => {
  await scenario(async ({ f, R, C, G, S, pC, pG, O, OPEN }, tx) => {
    const admin = adminCtx(f.tenant)

    // --- Pending: the admin sees ROOT CREDIT agents only; players lost 200 since R's opening row → −200 FROM_AGENT.
    const enhanced = await settlementsQueryResolvers.enhancedPendingSettlements(null, { schemeType: 'CREDIT' }, admin)
    assert.deepEqual(enhanced.map((r: any) => r.agentId), [R.id], 'admin: root CREDIT agents only')
    const row = enhanced[0]
    assert.equal(row.pendingAmount, -200)
    assert.equal(row.settlementDirection, 'FROM_AGENT')
    assert.equal(row.settlementType, 'P_L')
    assert.equal(row.periodFrom, O.toISOString(), 'window starts at the last POSTED settlement (the opening row)')
    assert.equal(row.periodTo, OPEN.toISOString(), 'window ends before the still-open bet')
    assert.equal(row.lastSettlementDate, null, 'the 0 opening row is not a last settlement')
    const casino = row.settlementBreakdownByDomain.find((d: any) => d.domain === 'casino')
    assert.deepEqual([casino.amount, casino.agentShare, casino.shareRate, casino.cutAmount], [-200, -200, 100, 0], 'casino counted although R allows sports only')
    assert.equal(row.subAgentsCount, 2)
    const viaC = row.subAgents.find((s: any) => s.subAgentId === C.id)
    assert.deepEqual([viaC.totalPL, viaC.totalShare], [-200, -200], 'C subtree (pC + pG) at 100%')
    const plain = await settlementsQueryResolvers.pendingSettlements(null, { schemeType: 'CREDIT' }, admin)
    assert.deepEqual(plain.map((r: any) => [r.agentId, r.pendingAmount, r.settlementDirection]), [[R.id, -200, 'FROM_AGENT']])

    // An agent never sees its own CREDIT row; its parent lists it among its direct children.
    assert.deepEqual(await settlementsQueryResolvers.enhancedPendingSettlements(null, {}, agentCtx(f.tenant, C.id)), [])
    const ofR = await settlementsQueryResolvers.subAgentsPendingSettlements(null, {}, agentCtx(f.tenant, R.id))
    assert.deepEqual(ofR.map((r: any) => r.agentId).sort(), [C.id, S.id].sort(), 'R: its direct children, not G')
    const cRow = ofR.find((r: any) => r.agentId === C.id)
    assert.equal(cRow.pendingAmount, -1200, 'C has no settlement yet: since its creation, both pC losses and pG win')
    assert.equal(cRow.settlementDirection, 'FROM_AGENT')
    assert.equal(ofR.find((r: any) => r.agentId === S.id).pendingAmount, 0)
    const ofC = await settlementsQueryResolvers.subAgentsPendingSettlements(null, {}, agentCtx(f.tenant, C.id))
    assert.deepEqual(ofC.map((r: any) => [r.agentId, r.pendingAmount, r.settlementDirection]), [[G.id, 300, 'TO_AGENT']], 'players won → the parent pays')
    assert.deepEqual(await settlementsQueryResolvers.subAgentsPendingSettlements(null, {}, agentCtx(f.tenant, G.id)), [])

    // --- Who may settle: the direct parent only.
    assert.equal((await settle(agentCtx(f.tenant, R.id), G.id)).message, 'You can only settle your direct sub-agents.', 'grandparent')
    assert.equal((await settle(agentCtx(f.tenant, S.id), C.id)).message, 'You can only settle your direct sub-agents.', 'sibling')
    assert.equal((await settle(agentCtx(f.tenant, C.id), C.id)).message, 'You can only settle your direct sub-agents.', 'itself')
    assert.equal((await settle(admin, C.id)).message, credit.CREDIT_DIRECT_PARENT_ONLY, 'the admin settles roots only')
    const other = await fixture(tx)
    assert.match((await settle(adminCtx(other.tenant), R.id)).message, /does not belong to this tenant/, 'another tenant')
    assert.match((await settle(agentCtx(f.tenant, R.id), C.id, { amount: 100 })).message, /partial amounts are not allowed/)
    const before = await tx.execute(sql`SELECT count(*)::int n FROM agent_settlements WHERE agent_id IN (${R.id}, ${C.id}, ${G.id})`)
    assert.equal(before.rows[0].n, 1, 'no refused call posted anything (only R opening row)')

    // --- The admin settles R (root): the displayed window, the whole amount.
    const wallets = async () => (await tx.execute(sql`SELECT user_id, cash::numeric cash FROM wallets WHERE user_id IN (${pC.id}, ${pG.id}) ORDER BY user_id`)).rows.map((r: any) => Number(r.cash))
    const walletsBefore = await wallets()
    const done = await settle(admin, R.id, { periodTo: row.periodTo, amount: 200 })
    assert.equal(done.success, true, done.message)
    assert.equal(done.settlement.amount, 200)
    assert.equal(done.settlement.direction, 'FROM_AGENT')
    assert.equal(done.settlement.agent.schemeType, 'CREDIT')
    const posted = (await tx.execute(sql`SELECT total_amount::numeric amt, status, period_from, period_to, settled_by_agent_id FROM agent_settlements WHERE agent_id = ${R.id} AND total_amount <> 0`)).rows
    assert.equal(posted.length, 1)
    assert.deepEqual([Number(posted[0].amt), posted[0].status, posted[0].settled_by_agent_id], [-200, 'POSTED', null])
    assert.equal(new Date(posted[0].period_from).getTime(), O.getTime())
    assert.equal(new Date(posted[0].period_to).getTime(), OPEN.getTime())
    assert.deepEqual(await wallets(), walletsBefore, 'no player wallet moved')
    const agentWallets = await tx.execute(sql`SELECT count(*)::int n FROM agent_wallets WHERE agent_id IN (${R.id}, ${C.id}, ${G.id})`)
    assert.equal(agentWallets.rows[0].n, 0, 'no agent wallet moved')
    const txn = (await tx.execute(sql`SELECT amount::numeric amount, direction, settlement_type FROM agent_settlement_transactions WHERE agent_id = ${R.id}`)).rows
    assert.deepEqual(txn.map((r: any) => [Number(r.amount), r.direction, r.settlement_type]), [[200, 'FROM_AGENT', 'P_L']])

    // Next pending is 0: R leaves the list, and settling again is refused.
    assert.deepEqual(await settlementsQueryResolvers.enhancedPendingSettlements(null, { schemeType: 'CREDIT' }, admin), [])
    assert.equal((await settle(admin, R.id)).message, credit.CREDIT_NOTHING_TO_SETTLE)

    // R settles C (its direct child).
    const cDone = await settle(agentCtx(f.tenant, R.id), C.id)
    assert.equal(cDone.success, true, cDone.message)
    const cPosted = (await tx.execute(sql`SELECT total_amount::numeric amt, settled_by_agent_id FROM agent_settlements WHERE agent_id = ${C.id}`)).rows
    assert.deepEqual(cPosted.map((r: any) => [Number(r.amt), r.settled_by_agent_id]), [[-1200, R.id]])
    assert.equal((await settle(agentCtx(f.tenant, R.id), C.id)).message, credit.CREDIT_NOTHING_TO_SETTLE)

    // --- History: real CREDIT settlements in, 0 opening rows out.
    const history = await settlementsQueryResolvers.allSettlementHistory(null, {}, admin)
    const rRows = history.filter((h: any) => h.agentId === R.id)
    assert.deepEqual(rRows.map((h: any) => [h.totalAmount, h.direction, h.notes]), [[-200, 'FROM_AGENT', 'credit qa settle']])
    const agentsQ = buildAgentsQueryResolvers()
    const downline = await agentsQ.downlineSettlementHistory(null, { periodFrom: '2000-01-01', periodTo: '2100-01-01' }, agentCtx(f.tenant, R.id))
    assert.deepEqual(downline.map((h: any) => [h.agentId, h.totalAmount]), [[C.id, -1200]], "S's opening row is not in R's downline history")
    const own = await agentsQ.agentSettlements(null, { agentId: R.id, periodFrom: '2000-01-01', periodTo: '2100-01-01' }, admin)
    assert.deepEqual(own.map((h: any) => h.totalAmount), [-200], "R's own history: no opening row")
    const fresh = await settlementsQueryResolvers.subAgentsPendingSettlements(null, {}, agentCtx(f.tenant, R.id))
    assert.ok(fresh.find((r: any) => r.agentId === C.id).lastSettlementDate, 'C now has a last settlement')
    assert.equal(fresh.find((r: any) => r.agentId === S.id).lastSettlementDate, null, "S's opening row is not a last settlement")

    // --- ChipAccount.unsettledPnl: an AGENT's pending with its parent; null for a PLAYER.
    const field = settlementsResolvers.ChipAccount.unsettledPnl
    assert.equal(await field({ accountType: 'AGENT', id: G.id }, {}, agentCtx(f.tenant, C.id)), 300, 'G: its parent owes it 300')
    assert.equal(await field({ accountType: 'AGENT', id: R.id }, {}, adminCtx(f.tenant)), 0, 'R: just settled')
    assert.equal(await field({ accountType: 'PLAYER', id: String(pG.id) }, {}, adminCtx(f.tenant)), null)
  })
})

test('the agent list and the dashboard Agents tab read the CREDIT pending', async () => {
  await scenario(async ({ f, R, C, G, S, A, bet }, tx) => {
    const { AgentListStatsService } = await import('../../agents/services/AgentListStatsService.js')
    const { getAgentsTab } = await import('../../../services/dashboardTabsService.js')
    // A second root whose player won 70 net: the admin owes it.
    const R2 = await f.agent('CREDIT')
    await tx.update(t.agents).set({ createdAt: A }).where(eq(t.agents.id, R2.id))
    const p2 = await f.player('AGENT_CREDIT', R2)
    await tx.insert(t.casinoBets).values(bet(p2.id, new Date(Date.now() - 35 * MIN), { status: 'won', stake: '30', payout: '100', winAmount: '100', netAmount: '70' }))

    // Agent list: AgentListStats.pendingSettlement, signed like the Settlement Center rows.
    const stats = await new AgentListStatsService().getStatsForAgents([R.id, C.id, G.id, S.id, R2.id], f.tenant)
    assert.deepEqual([R, C, G, S, R2].map((a) => stats.get(a.id)?.pendingSettlement), [-200, -1200, 300, 0, 70])

    // Dashboard Agents tab (admin): root CREDIT agents only. R owes the admin 200; the admin owes R2 70.
    const range = { dateFrom: new Date(0).toISOString(), dateTo: new Date(Date.now() + MIN).toISOString() }
    const tab = await getAgentsTab({ tenant: f.tenant }, range)
    assert.deepEqual([tab.settlementOwed, tab.settlementOwing, tab.agentsWithBalance], [200, 70, 2])

    const done = await settle(adminCtx(f.tenant), R.id)
    assert.equal(done.success, true, done.message)
    const after = await getAgentsTab({ tenant: f.tenant }, range)
    assert.deepEqual([after.settlementOwed, after.settlementOwing, after.agentsWithBalance], [0, 70, 1], 'R settled: only R2 carries a balance')
  })
})
