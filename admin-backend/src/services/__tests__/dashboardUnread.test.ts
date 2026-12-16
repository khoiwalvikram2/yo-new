/**
 * overviewKPIs never shows a part it could not read as 0 without saying so. For one whitelabel a failed sports,
 * casino, matka or bonus read, and a failure inside the readers that used to hide one (commission, the active
 * player count, agent settlements, the player metrics, pending approvals), keeps its old figure but is named in
 * `unread` and logged. In "All whitelabels" mode such a whitelabel is left out whole and named in leftOut instead.
 * No database: the sources are stand-ins.
 *   node --test --import tsx src/services/__tests__/dashboardUnread.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildSchema, type GraphQLObjectType } from 'graphql';
import { typeDefs } from '@src/types/graphql.js';
import { getDashboardKPIs, type DashboardKPIDeps, type KpiSources } from '../dashboardService.js';
import type { UnreadDetail, UnreadPart } from '../dashboardUnread.js';

const range = { dateFrom: '2026-11-30T18:30:00.000Z', dateTo: '2026-12-01T18:29:59.999Z' };
const failing = () => Promise.reject(new Error('Unavailable'));

/** One whitelabel's sources: sports 1000 staked / 100 GGR, casino 500 / 60, matka 200 / 40. */
function sources(over: Partial<KpiSources> = {}): KpiSources {
  return {
    sports: async () => ({ totalStakes: 1000, grossGamingRevenue: 100, totalExposure: 50, betCount: 10 }),
    casino: async () => ({ totalStakes: 500, grossGamingRevenue: 60, betCount: 5 }),
    matka: async () => ({ totalStakes: 200, grossGamingRevenue: 40, totalExposure: 5, betCount: 2 }),
    bonus: async () => ({ totalRedeemed: 10 }),
    bonusGgr: async () => ({ casino: 0, matka: 0, total: 0 }),
    commission: async () => 30,
    players: async () => ({ totalPlayers: 100, newPlayers: 5, activePlayers: 20 }),
    agents: async () => ({ totalSettlement: 1, liveSettlement: 2, totalCommission: 3 }),
    advanced: async () => ({}),
    approvals: async () => ({ approvalsPending: [], alerts: [] }),
    ledger: async () => ({ depositVolume: 100, withdrawalVolume: 50, depositCount: 1, withdrawalCount: 1 }),
    manual: async () => ({ manualDepositVolume: 0, manualWithdrawalVolume: 0, manualDepositCount: 0, manualWithdrawalCount: 0 }),
    ...over,
  } as KpiSources;
}

/** A reader that used to hide a failure: it reports `part` and answers its old fallback. */
const hides = <T>(part: UnreadPart, fallback: T) =>
  async (...args: unknown[]) => {
    const unread = args.find((arg) => arg && typeof arg === 'object' && 'add' in (arg as object)) as { add: (p: UnreadPart, e: unknown) => void } | undefined;
    assert.ok(unread, `${part}'s reader is handed the unread parts`);
    unread.add(part, new Error(`${part} unavailable`));
    return fallback;
  };

/** Each tenant's own sources, else `fallback`'s: every source is handed a tenant, or a filter carrying one. */
function byTenant(perTenant: Record<string, KpiSources>, fallback: KpiSources): KpiSources {
  const tenantOf = (arg: unknown) => (typeof arg === 'string' ? arg : (arg as { tenant: string }).tenant);
  return Object.fromEntries(Object.keys(fallback).map((key) => [key, (...args: unknown[]) =>
    ((perTenant[tenantOf(args[0])] ?? fallback) as unknown as Record<string, (...a: unknown[]) => unknown>)[key](...args)])) as unknown as KpiSources;
}

function deps(src: KpiSources, perTenant: Record<string, KpiSources> = {}) {
  const logged: Array<{ whitelabelId: string; part: string }> = [];
  const leftOutLog: string[] = [];
  const d: DashboardKPIDeps = {
    whitelabels: async () => [{ id: 'a', name: 'Alpha Club' }, { id: 'b', name: 'Bravo Bet' }],
    currency: async () => 'INR',
    rate: async () => 80,
    warn: ({ whitelabelId }) => { leftOutLog.push(whitelabelId); },
    warnUnread: ({ whitelabelId, part }: UnreadDetail) => { logged.push({ whitelabelId, part }); },
    sources: byTenant(perTenant, src),
  };
  return { deps: d, logged, leftOutLog };
}

describe('overviewKPIs for one whitelabel: a part it could not read is named, never a silent 0', () => {
  it('names nothing when every read answers', async () => {
    const { deps: d, logged } = deps(sources());
    const kpis = await getDashboardKPIs('a', 'a', range, d);
    assert.deepEqual(kpis.unread, []);
    assert.equal(kpis.turnover, 1700);
    assert.deepEqual(logged, []);
  });

  it('a failed sports read is named and logged; the other products\' figures stay', async () => {
    const { deps: d, logged } = deps(sources({ sports: failing }));
    const kpis = await getDashboardKPIs('a', 'a', range, d);
    assert.deepEqual(kpis.unread, ['Sports']);
    assert.equal(kpis.turnover, 700);
    assert.equal(kpis.casinoGGR, 60);
    assert.deepEqual(logged, [{ whitelabelId: 'a', part: 'Sports' }]);
  });

  it('casino, matka and bonus alike, named in a fixed order', async () => {
    const { deps: d } = deps(sources({ bonusGgr: failing, bonus: failing, matka: failing, casino: failing }));
    assert.deepEqual((await getDashboardKPIs('a', 'a', range, d)).unread, ['Casino', 'Matka', 'Bonus', 'Bonus GGR']);
  });

  it('the readers that used to hide a failure report it: commission, active players, agents, player metrics, approvals', async () => {
    const { deps: d, logged } = deps(sources({
      commission: hides('Commission', 0),
      players: hides('Active players', { totalPlayers: 100, newPlayers: 5, activePlayers: 0 }),
      agents: hides('Agent settlements', { totalSettlement: 0, liveSettlement: 0, totalCommission: 0 }),
      advanced: hides('Player metrics', {}),
      approvals: hides('Pending approvals', { approvalsPending: [], alerts: [] }),
    }));
    const kpis = await getDashboardKPIs('a', 'a', range, d);
    assert.deepEqual(kpis.unread, ['Commission', 'Active players', 'Agent settlements', 'Player metrics', 'Pending approvals']);
    assert.equal(logged.length, 5);
    // The figures keep their old fallback (the schema has no null for them); the client names the parts.
    assert.equal(kpis.totalPlayers, 100);
  });
});

describe('overviewKPIs in "All whitelabels" mode: a whitelabel with a part it could not read is left out whole', () => {
  it('names it in leftOut and adds only the others; unread stays empty', async () => {
    const { deps: d, logged, leftOutLog } = deps(sources(), { a: sources({ commission: hides('Commission', 0) }) });
    const kpis = await getDashboardKPIs(undefined, undefined, range, d);
    assert.deepEqual(kpis.leftOut, ['Alpha Club']);
    assert.deepEqual(kpis.unread, []);
    assert.equal(kpis.turnover, 1700, 'only Bravo Bet is added');
    assert.deepEqual(logged, [{ whitelabelId: 'a', part: 'Commission' }]);
    assert.deepEqual(leftOutLog, ['a']);
  });

  it('a failed sports read leaves the whitelabel out too', async () => {
    const { deps: d } = deps(sources(), { b: sources({ sports: failing }) });
    assert.deepEqual((await getDashboardKPIs(undefined, undefined, range, d)).leftOut, ['Bravo Bet']);
  });
});

describe('the schema', () => {
  it('OverviewKPIs and DashboardTrendSeries answer unread as a list of part names', () => {
    const schema = buildSchema(typeDefs);
    for (const type of ['OverviewKPIs', 'DashboardTrendSeries']) {
      const field = (schema.getType(type) as GraphQLObjectType).getFields().unread;
      assert.equal(String(field?.type), '[String!]!', type);
    }
  });
});
