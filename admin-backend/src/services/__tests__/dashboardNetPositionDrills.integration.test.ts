/**
 * The Net Position card's drill-down lists (np_* kinds), against DATABASE_URL, READ ONLY: each list is all time
 * whatever period the dashboard has, and its rows add up to the card's line.
 *   node --env-file-if-exists=.env --test --import tsx src/services/__tests__/dashboardNetPositionDrills.integration.test.ts
 */
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { db, pool } from '@src/db/client.js';
import { getDashboardDrilldown } from '../dashboardDrilldownService.js';
import { readNetPositionPart } from '../dashboardNetPositionReads.js';

after(async () => {
  await pool.end().catch(() => {});
});

async function busiestTenant(): Promise<string | null> {
  const found = await db.execute(sql`SELECT tenant FROM wallets GROUP BY tenant ORDER BY COUNT(*) DESC, tenant LIMIT 1`);
  return (found.rows[0] as { tenant?: string } | undefined)?.tenant ?? null;
}

/** Σ of the column `key` over every row of the list, paging 100 at a time. */
async function listSum(tenant: string, kind: string, key: string): Promise<{ sum: number; subtitle: string }> {
  let offset = 0;
  let sum = 0;
  let subtitle = '';
  for (;;) {
    const page = await getDashboardDrilldown({ tenant }, { kind, limit: 100, offset });
    subtitle = page.subtitle;
    const index = page.columns.findIndex((column) => column.key === key);
    assert.ok(index >= 0, `${kind} has a ${key} column`);
    for (const row of page.rows) sum += Number(row.cells[index] ?? 0) || 0;
    offset += page.rows.length;
    if (page.rows.length === 0 || offset >= page.total) break;
  }
  return { sum, subtitle };
}

describe('Net Position drill-downs (read only)', () => {
  it('every list adds up to its line', async (t) => {
    const tenant = await busiestTenant();
    if (!tenant) return t.skip('no wallet anywhere in this database');
    const part = await readNetPositionPart(tenant, new Date());
    const lines: Array<[string, string, number]> = [
      ['np_deposits', 'amount', part.deposits],
      ['np_withdrawals', 'amount', part.withdrawals],
      ['np_withdrawals_in_progress', 'amount', part.withdrawalsInProgress],
      ['np_cash', 'cash', part.cashBalance],
      ['np_referral', 'referral', part.referralBalance],
      ['np_chips', 'chips', part.creditChips],
      ['np_bonus', 'amount', part.bonus.cashBonus + part.bonus.otp + part.bonus.rollOver + part.bonus.other],
      ['np_direct_credit', 'ggr', part.directCreditPL],
    ];
    for (const [kind, key, figure] of lines) {
      const { sum, subtitle } = await listSum(tenant, kind, key);
      assert.ok(Math.abs(sum - figure) < 0.01, `${kind}: rows ${sum} vs line ${figure}`);
      assert.match(subtitle, /^All time/, `${kind} says All time`);
    }
  });

  it("is all time whatever the dashboard's period", async (t) => {
    const tenant = await busiestTenant();
    if (!tenant) return t.skip('no wallet anywhere in this database');
    const yesterday = new Date(Date.now() - 86_400_000).toISOString();
    const page = await getDashboardDrilldown({ tenant }, { kind: 'np_deposits', dateFrom: yesterday, dateTo: new Date().toISOString() });
    assert.match(page.subtitle, /^All time/);
  });
});
