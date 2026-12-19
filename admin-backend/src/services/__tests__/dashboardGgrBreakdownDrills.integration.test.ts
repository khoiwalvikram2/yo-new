/**
 * The GGR Breakdown card's drill-down lists (ggr_bets / ggr_wins, arg = the product), against DATABASE_URL, READ
 * ONLY: a product's bets less its wins is that product's GGR on settled bets (cash and bonus wallet), and the three
 * products together are the GGR by player list.
 *   node --env-file-if-exists=.env --test --import tsx src/services/__tests__/dashboardGgrBreakdownDrills.integration.test.ts
 */
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { db, pool } from '@src/db/client.js';
import { getDashboardDrilldown } from '../dashboardDrilldownService.js';

after(async () => {
  await pool.end().catch(() => {});
});

const to = new Date();
const from = new Date(to.getTime() - 400 * 86_400_000);
const window = { dateFrom: from.toISOString(), dateTo: to.toISOString() };

async function busiestTenant(): Promise<string | null> {
  const found = await db.execute(sql`
    SELECT tenant FROM (
      SELECT tenant FROM casino_bets UNION ALL SELECT tenant FROM sports_bets UNION ALL SELECT tenant FROM matka_bets
    ) b GROUP BY tenant ORDER BY COUNT(*) DESC, tenant LIMIT 1`);
  return (found.rows[0] as { tenant?: string } | undefined)?.tenant ?? null;
}

/** Σ of the column `key` over every row of the list, paging 100 at a time. */
async function listSum(tenant: string, kind: string, arg: string | null, key: string): Promise<number> {
  let offset = 0;
  let sum = 0;
  for (;;) {
    const page = await getDashboardDrilldown({ tenant }, { kind, arg, ...window, limit: 100, offset });
    const index = page.columns.findIndex((column) => column.key === key);
    assert.ok(index >= 0, `${kind} has a ${key} column`);
    for (const row of page.rows) sum += Number(row.cells[index] ?? 0) || 0;
    offset += page.rows.length;
    if (page.rows.length === 0 || offset >= page.total) break;
  }
  return sum;
}

/** The settled stakes of a product in the window, every wallet (sports: the liability, as the Turnover card). */
async function settledStakes(tenant: string, product: 'sports' | 'casino' | 'matka'): Promise<number> {
  const query = {
    sports: sql`SELECT COALESCE(SUM(COALESCE(liability::numeric, stake::numeric, 0)), 0) AS s FROM sports_bets
      WHERE tenant = ${tenant} AND status::text IN ('won', 'lost', 'settled') AND created_at >= ${from} AND created_at <= ${to}`,
    casino: sql`SELECT COALESCE(SUM(COALESCE(stake::numeric, 0)), 0) AS s FROM casino_bets
      WHERE tenant = ${tenant} AND status::text IN ('won', 'lost') AND created_at >= ${from} AND created_at <= ${to}`,
    matka: sql`SELECT COALESCE(SUM(COALESCE(bet_amount::numeric, 0)), 0) AS s FROM matka_bets
      WHERE tenant = ${tenant} AND status::text IN ('won', 'lost') AND created_at >= ${from} AND created_at <= ${to}`,
  }[product];
  const found = await db.execute(query);
  return Number((found.rows[0] as { s?: unknown } | undefined)?.s ?? 0);
}

const close = (actual: number, expected: number, message: string) =>
  assert.ok(Math.abs(actual - expected) < 0.01, `${message}: ${actual} vs ${expected}`);

describe('GGR Breakdown drill-downs (read only)', () => {
  it('each product\'s bets are its settled stakes, and bets less wins add up to GGR by player', async (t) => {
    const tenant = await busiestTenant();
    if (!tenant) return t.skip('no bet anywhere in this database');
    let ggr = 0;
    for (const product of ['sports', 'casino', 'matka'] as const) {
      const bets = await listSum(tenant, 'ggr_bets', product, 'amount');
      const wins = await listSum(tenant, 'ggr_wins', product, 'amount');
      close(bets, await settledStakes(tenant, product), `${product} bets`);
      ggr += bets - wins;
    }
    close(ggr, await listSum(tenant, 'ggr_players', null, 'ggr'), 'bets less wins, every product');
  });

  it('names the product in its subtitle', async () => {
    const tenant = (await busiestTenant()) ?? 'none';
    const page = await getDashboardDrilldown({ tenant }, { kind: 'ggr_wins', arg: 'casino', ...window, limit: 1 });
    assert.match(page.subtitle, /casino/i);
  });
});
