/**
 * "All whitelabels" drill-downs list every whitelabel's rows together. Each row's money stays in its own
 * whitelabel's currency (a row is one player's, agent's or request's), so the row names that currency and the client
 * shows its symbol instead of converting the amount as if it were the platform's. A row that cannot tell is not given
 * a guessed currency. For one whitelabel nothing changes: no row names a currency.
 *   node --test --import tsx src/services/__tests__/dashboardDrillCurrency.test.ts
 */
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { rowCurrencies, type DrillCurrencyDeps } from '../dashboardDrillCurrency.js';

const AGENT = '7d3f1c2a-0000-4000-8000-000000000001';

function deps(): { deps: DrillCurrencyDeps; currencyReads: string[] } {
  const currencyReads: string[] = [];
  return {
    currencyReads,
    deps: {
      tenantsOf: async (playerIds, agentIds) => {
        assert.deepEqual([...playerIds].sort(), [1, 2, 3]);
        assert.deepEqual(agentIds, [AGENT]);
        return { players: new Map([[1, 'a'], [2, 'c'], [3, 'a']]), agents: new Map([[AGENT, 'b']]) };
      },
      currency: async (tenant) => {
        currencyReads.push(tenant);
        if (tenant === 'c') throw new Error('No app config');
        return ({ a: 'INR', b: 'USD' } as Record<string, string>)[tenant];
      },
    },
  };
}

describe('drill-down rows in "All whitelabels" mode', () => {
  it('name their own whitelabel\'s currency, through the player or else the agent; nothing is guessed', async () => {
    const { deps: d, currencyReads } = deps();
    const rows = [
      { playerId: 1, agentId: AGENT },
      { playerId: null, agentId: AGENT },
      { playerId: null, agentId: null },
      { playerId: 2, agentId: null },
      { playerId: 3, agentId: 'not-an-agent-id' },
    ];
    assert.deepEqual(await rowCurrencies(rows, d), ['INR', 'USD', null, null, 'INR']);
    assert.deepEqual(currencyReads.sort(), ['a', 'b', 'c'], 'each whitelabel\'s currency is read once');
  });

  it('read nothing for an empty page', async () => {
    const reads: string[] = [];
    const d: DrillCurrencyDeps = {
      tenantsOf: async () => { reads.push('tenants'); return { players: new Map(), agents: new Map() }; },
      currency: async (tenant) => { reads.push(tenant); return 'INR'; },
    };
    assert.deepEqual(await rowCurrencies([], d), []);
    assert.deepEqual(reads, []);
  });
});

describe('drill-downs against the database (read only)', { skip: !process.env.DATABASE_URL }, () => {
  after(async () => {
    const { pool } = await import('@src/db/client.js');
    await pool.end().catch(() => {});
  });

  it('core mode names each player row\'s currency and says the amounts keep it; one whitelabel names none', async () => {
    const { getDashboardDrilldown } = await import('../dashboardDrilldownService.js');
    const { getWhitelabelBaseCurrency } = await import('../dashboardService.js');
    const now = new Date();
    const input = { kind: 'bettors', dateFrom: new Date(now.getTime() - 365 * 86_400_000).toISOString(), dateTo: now.toISOString(), limit: 100 };
    const core = await getDashboardDrilldown({}, input, now);
    const { db } = await import('@src/db/client.js');
    const { sql } = await import('drizzle-orm');
    for (const row of core.rows.filter((r) => r.playerId !== null)) {
      const found = await db.execute(sql`SELECT tenant FROM users WHERE id = ${row.playerId}`);
      const tenant = String((found.rows[0] as { tenant: string }).tenant);
      assert.equal(row.currency, await getWhitelabelBaseCurrency(tenant), `row ${row.id}`);
    }
    assert.match(core.subtitle, /each amount in its own whitelabel's currency/);
    const one = await getDashboardDrilldown({ tenant: 'demo-club' }, input, now);
    assert.ok(one.rows.every((r) => r.currency === null));
    assert.doesNotMatch(one.subtitle, /own whitelabel's currency/);
  });
});
