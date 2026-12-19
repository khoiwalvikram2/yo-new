/**
 * The GGR Breakdown card (owner 2026-12-19): the Financial tab splits the GGR card into each product's bets and
 * wins (casino bets = cash + every bonus wallet). overviewKPIs carries what the card needs beside the product
 * turnover and GGR: the casino bonus-wallet stakes and the bonus-wallet GGR by product, for one whitelabel, for
 * "All whitelabels" and for an agent. GGR stays the sum of the product parts, so the card adds up to the GGR card.
 * No database: the sources are stand-ins.
 *   node --env-file-if-exists=.env --test --import tsx src/services/__tests__/dashboardGgrBreakdown.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildSchema, type GraphQLObjectType } from 'graphql';
import { typeDefs } from '@src/types/graphql.js';
import { getDashboardKPIs, type DashboardKPIDeps, type DashboardKPIs, type KpiSources } from '../dashboardService.js';
import { getAgentDashboardKPIs, type AgentDashboardDeps } from '../agentDashboardKPIs.js';

const range = { dateFrom: '2026-11-30T18:30:00.000Z', dateTo: '2026-12-01T18:29:59.999Z' };

/** Sports 1000 / 100, casino cash 500 / 60, matka (every wallet) 200 / 40; bonus bets: casino 150 staked / 20, matka 8. */
function sources(over: Partial<KpiSources> = {}): KpiSources {
  return {
    sports: async () => ({ totalStakes: 1000, grossGamingRevenue: 100, totalExposure: 0, betCount: 10 }),
    casino: async () => ({ totalStakes: 500, grossGamingRevenue: 60, betCount: 5 }),
    matka: async () => ({ totalStakes: 200, grossGamingRevenue: 40, totalExposure: 0, betCount: 2 }),
    bonus: async () => ({ totalRedeemed: 0 }),
    bonusGgr: async () => ({ casino: 20, matka: 8, total: 28, casinoStake: 150 }),
    commission: async () => 0,
    players: async () => ({ totalPlayers: 1, newPlayers: 0, activePlayers: 1 }),
    agents: async () => ({ totalSettlement: 0, liveSettlement: 0, totalCommission: 0 }),
    advanced: async () => ({}),
    approvals: async () => ({ approvalsPending: [], alerts: [] }),
    ledger: async () => ({ depositVolume: 0, withdrawalVolume: 0, depositCount: 0, withdrawalCount: 0 }),
    manual: async () => ({ manualDepositVolume: 0, manualWithdrawalVolume: 0, manualDepositCount: 0, manualWithdrawalCount: 0 }),
    ...over,
  } as KpiSources;
}

function deps(src: KpiSources): DashboardKPIDeps {
  return {
    whitelabels: async () => [{ id: 'a', name: 'Alpha Club' }, { id: 'b', name: 'Bravo Bet' }],
    currency: async () => 'INR',
    rate: async () => 80,
    warn: () => {},
    warnUnread: () => {},
    sources: src,
  };
}

/** GGR is the sum of the product parts the card shows: each product's cash GGR plus its bonus-wallet GGR. */
function assertPartsAddUp(k: DashboardKPIs) {
  assert.equal(k.sportsGGR + k.casinoGGR + k.casinoBonusGGR + k.matkaGGR + k.matkaBonusGGR, k.ggr);
}

describe('overviewKPIs carries the GGR Breakdown figures', () => {
  it('one whitelabel: casino bonus-wallet stakes and the bonus GGR by product', async () => {
    const k = await getDashboardKPIs('a', 'a', range, deps(sources()));
    assert.equal(k.casinoBonusTurnover, 150);
    assert.equal(k.casinoBonusGGR, 20);
    assert.equal(k.matkaBonusGGR, 8);
    assert.equal(k.ggr, 220, 'cash 100 + 60 + 32, plus bonus bets 28');
    assertPartsAddUp(k);
  });

  it('a bonus GGR read that fails counts its figures as 0, as bonusGGR does', async () => {
    const k = await getDashboardKPIs('a', 'a', range, deps(sources({ bonusGgr: () => Promise.reject(new Error('Unavailable')) })));
    assert.equal(k.casinoBonusTurnover, 0);
    assert.equal(k.casinoBonusGGR, 0);
    assert.equal(k.matkaBonusGGR, 0);
    assertPartsAddUp(k);
  });

  it('"All whitelabels": each whitelabel\'s figures are added', async () => {
    const k = await getDashboardKPIs(undefined, undefined, range, deps(sources()));
    assert.deepEqual(k.leftOut, []);
    assert.equal(k.casinoBonusTurnover, 300);
    assert.equal(k.casinoBonusGGR, 40);
    assert.equal(k.matkaBonusGGR, 16);
    assertPartsAddUp(k);
  });

  it('an agent: the agent\'s players\' casino bonus-wallet stakes and bonus GGR', async () => {
    const domain = (stakes: number, ggr: number) => async () => ({ totalStakes: stakes, grossGamingRevenue: ggr, totalExposure: 0, betCount: 1 });
    const agentDeps: AgentDashboardDeps = {
      currency: async () => 'INR',
      sportsKPIs: domain(1000, 100),
      casinoKPIs: domain(500, 40),
      matkaKPIs: domain(90, 30),
      bonusKPIs: async () => ({ totalRedeemed: 0 }),
      bonusWalletGgr: async () => ({ casino: 10, matka: 5, total: 15, casinoStake: 70 }),
      moneyTotals: async () => ({ depositVolume: 0, depositCount: 0, withdrawalVolume: 0, withdrawalCount: 0 }),
      playerTotals: async () => ({ totalPlayers: 1, newPlayers: 0, activePlayers: 1 }),
    };
    const k = await getAgentDashboardKPIs({ tenant: 'a', agentId: 'agent-1' }, range, agentDeps);
    assert.equal(k.casinoBonusTurnover, 70);
    assert.equal(k.casinoBonusGGR, 10);
    assert.equal(k.matkaBonusGGR, 5);
    assertPartsAddUp(k);
  });

  it('OverviewKPIs answers the three figures as Float!', () => {
    const fields = (buildSchema(typeDefs).getType('OverviewKPIs') as GraphQLObjectType).getFields();
    for (const name of ['casinoBonusTurnover', 'casinoBonusGGR', 'matkaBonusGGR']) {
      assert.equal(String(fields[name]?.type), 'Float!', name);
    }
  });
});
