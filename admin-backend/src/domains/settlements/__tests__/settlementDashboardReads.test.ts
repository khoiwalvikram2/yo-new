import { afterEach, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { db } from '@src/db/client.js'
import { AgentsRepo } from '@src/repos/agents/AgentsRepo.js'
import { AgentListStatsService } from '@src/domains/agents/services/AgentListStatsService.js'
import { AgentSettlementTransactionsRepo } from '@src/repos/settlements/AgentSettlementTransactionsRepo.js'
import { CommissionPayoutsRepo } from '@src/repos/settlements/CommissionPayoutsRepo.js'
import { settlementsQueryResolvers } from '../resolvers/queries.js'

const context = { tenant: 'dashboard-test', user: { type: 'admin', sub: 'test' }, permissions: [{ domain: 'settlements.center', actions: ['view'] }] }
afterEach(() => mock.restoreAll())

describe('Settlement Center report reads', () => {
  it('empty scheme lists stop before fetching history, credentials or commission', async () => {
    mock.method(AgentsRepo.prototype, 'list', async () => [])
    mock.method(db, 'select', () => { throw new Error('Empty list must not run more SQL') })
    assert.deepEqual(await settlementsQueryResolvers.enhancedPendingSettlements(null, { schemeType: 'SHARING' }, context), [])
  })

  // CREDIT moves chips by Deposit / Withdraw since 2026-11-02. Its agents may still carry a stale
  // settlement_balance; the settlement centre must neither read nor show it.
  const creditRow = (id: string, parentAgentId: string | null, balance: number) => ({ id, parentAgentId, tenantId: 'dashboard-test', schemeType: 'CREDIT', settlementBalance: balance,
    settlementBalanceSports: balance, settlementBalanceCasino: 0, settlementBalanceMatka: 0 })

  it('the dashboard carries no CREDIT pending, no credit-player count and no CREDIT domain balances', async () => {
    mock.method(AgentsRepo.prototype, 'list', async () => [creditRow('root', null, 100), creditRow('child', 'root', 60)] as any)
    mock.method(AgentsRepo.prototype, 'getCreditFields', async () => { throw new Error('The retired CREDIT settlement balance must not be read') })
    mock.method(AgentListStatsService.prototype, 'getStatsForAgents', async () => { throw new Error('Dashboard must not calculate unrelated player statistics') })
    mock.method(AgentSettlementTransactionsRepo.prototype, 'list', async () => [])
    mock.method(CommissionPayoutsRepo.prototype, 'list', async () => [])
    const chain: any = { from: () => chain, where: () => chain, groupBy: async () => [], then: (resolve: (rows: unknown[]) => unknown) => Promise.resolve([]).then(resolve) }
    mock.method(db, 'select', () => chain)
    const result: Record<string, unknown> = await settlementsQueryResolvers.settlementDashboard(null, {}, context)
    assert.equal(result.pendingCommissionPayouts, 0)
    // The three CREDIT fields left the schema (spec 2026-11-02 §6); the resolver no longer returns them either.
    for (const key of ['pendingCreditSettlements', 'pendingDirectCreditAdjustments', 'domainBreakdown']) {
      assert.equal(key in result, false, key)
    }
  })

  // Since 2026-12-13 the admin settles its ROOT CREDIT agents here: 100% of the subtree P/L since the last settlement,
  // from the CREDIT engine (stubbed), never from the retired settlement balance.
  it('admin pending lists carry ROOT CREDIT agents from the CREDIT engine, never the retired balance', async () => {
    const credit = await import('../services/creditSettlement.js')
    const { AgentSettlementsRepo } = await import('@src/repos/agents/AgentSettlementsRepo.js')
    const { SettlementContributionService } = await import('../services/SettlementContributionService.js')
    mock.method(AgentsRepo.prototype, 'list', async () => [creditRow('root', null, 100), creditRow('other', null, -40), creditRow('child', 'root', 5)] as any)
    mock.method(AgentsRepo.prototype, 'getCreditFields', async () => { throw new Error('The retired CREDIT settlement balance must not be read') })
    mock.method(AgentListStatsService.prototype, 'getStatsForAgents', async () => new Map())
    mock.method(AgentSettlementTransactionsRepo.prototype, 'list', async () => [])
    mock.method(AgentSettlementTransactionsRepo.prototype, 'getTotalSettledByAgentIds', async () => new Map())
    // The 0 opening row of migration 0028 is not a last settlement.
    mock.method(AgentSettlementsRepo.prototype, 'listBatch', async () => [{ agentId: 'root', status: 'POSTED', totalAmount: '0', createdAt: new Date() }] as any)
    mock.method(SettlementContributionService.prototype, 'getPlayerContributions', async () => ({ directPlayers: [], subAgents: [],
      totals: { directPL: 0, subAgentPL: 0, directShare: 0, subAgentShare: 0, directPlayersCount: 0, subAgentsCount: 0 } }))
    const chain: any = { from: () => chain, where: () => chain, limit: () => chain, then: (resolve: (rows: unknown[]) => unknown) => Promise.resolve([]).then(resolve) }
    mock.method(db, 'select', () => chain)
    const ggr: Record<string, number> = { root: 150, other: 0, child: 999 }
    const periodFrom = new Date('2026-12-13T00:00:00Z'), periodTo = new Date('2026-12-13T06:00:00Z')
    mock.method(credit.creditSettlementDeps, 'engine', async () => ({
      pending: async (agent: any) => ({ periodFrom, periodTo, ggrByDomain: { sports: 0, casino: ggr[agent.id], matka: 0 }, totalGgr: ggr[agent.id],
        pendingAmount: credit.creditPendingFromGgr(ggr[agent.id]), direction: ggr[agent.id] ? 'FROM_AGENT' : 'NONE', openBetCutoff: null }),
    }) as any)
    const plain = await settlementsQueryResolvers.pendingSettlements(null, { schemeType: 'CREDIT' }, context)
    assert.deepEqual(plain.map((r: any) => [r.agentId, r.pendingAmount, r.settlementDirection, r.periodFrom]), [['root', -150, 'FROM_AGENT', periodFrom.toISOString()]],
      'roots only (child is its parent\'s), nothing pending left out')
    const enhanced = await settlementsQueryResolvers.enhancedPendingSettlements(null, {}, context)
    assert.deepEqual(enhanced.map((r: any) => [r.agentId, r.pendingAmount, r.lastSettlementDate, r.settledThisPeriod, r.totalShareForPeriod]), [['root', -150, null, 0, -150]])
  })
})
