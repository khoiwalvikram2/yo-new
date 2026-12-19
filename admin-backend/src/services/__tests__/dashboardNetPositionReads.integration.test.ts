/**
 * The Net Position card's reads for one whitelabel, against DATABASE_URL, READ ONLY (no inserts, no updates): every
 * figure is a finite number, the balances and withdrawals in progress match an independent sum written here with the
 * design's rules (players only, cash players for cash, credit players for chips), and every agent row is a root agent
 * of its scheme.
 *   node --env-file-if-exists=.env --test --import tsx src/services/__tests__/dashboardNetPositionReads.integration.test.ts
 */
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { db, pool } from '@src/db/client.js';
import { readNetPositionPart } from '../dashboardNetPositionReads.js';

after(async () => {
  await pool.end().catch(() => {});
});

const num = (value: unknown) => Number(value ?? 0) || 0;
const near = (actual: number, expected: number, label: string) =>
  assert.ok(Math.abs(actual - expected) < 0.01, `${label}: ${actual} vs ${expected}`);

/** The whitelabel with the most wallets: the richest data this database has (a fresh local DB has few). */
async function busiestTenant(): Promise<string | null> {
  const found = await db.execute(sql`
    SELECT tenant FROM wallets GROUP BY tenant ORDER BY COUNT(*) DESC, tenant LIMIT 1`);
  return (found.rows[0] as { tenant?: string } | undefined)?.tenant ?? null;
}

const notStaff = sql`NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.tenant = u.tenant)`;

describe('readNetPositionPart (read only)', () => {
  it('reads one whitelabel by the design rules', async (t) => {
    const tenant = await busiestTenant();
    if (!tenant) return t.skip('no wallet anywhere in this database');
    const part = await readNetPositionPart(tenant, new Date());

    for (const key of ['deposits', 'withdrawals', 'withdrawalsInProgress', 'cashBalance', 'referralBalance', 'creditChips', 'directCreditPL'] as const) {
      assert.ok(Number.isFinite(part[key]), `${key} is a number`);
    }
    for (const key of ['cashBonus', 'otp', 'rollOver', 'other'] as const) assert.ok(Number.isFinite(part.bonus[key]), `bonus.${key}`);
    assert.ok(part.deposits >= 0 && part.withdrawals >= 0, 'money in and out are never negative');
    assert.ok(part.withdrawalsInProgress >= 0);

    const balances = (await db.execute(sql`
      SELECT
        COALESCE(SUM(w.cash) FILTER (WHERE u.player_type::text IN ('REGULAR', 'SHARING_AGENT_PLAYER', 'COMMISSION_AGENT_PLAYER')), 0) AS cash,
        COALESCE(SUM(w.referral_balance) FILTER (WHERE u.player_type::text IN ('REGULAR', 'SHARING_AGENT_PLAYER', 'COMMISSION_AGENT_PLAYER')), 0) AS referral,
        COALESCE(SUM(w.cash) FILTER (WHERE u.player_type::text IN ('AGENT_CREDIT', 'WHITELABEL_CREDIT')), 0) AS chips
      FROM wallets w JOIN users u ON u.id = w.user_id
      WHERE w.tenant = ${tenant} AND u.tenant = ${tenant} AND ${notStaff}`)).rows[0] as Record<string, unknown>;
    near(part.cashBalance, num(balances.cash), 'cash balance');
    near(part.referralBalance, num(balances.referral), 'referral balance');
    near(part.creditChips, num(balances.chips), 'credit chips');

    const inProgress = (await db.execute(sql`
      SELECT COALESCE(SUM(w.amount), 0) AS amount
      FROM withdrawal_requests w JOIN users u ON u.id = w.user_id
      WHERE w.tenant = ${tenant} AND w.status::text IN ('PENDING', 'PROCESSING') AND ${notStaff}`)).rows[0] as Record<string, unknown>;
    near(part.withdrawalsInProgress, num(inProgress.amount), 'withdrawals in progress');

    const roots = new Map(((await db.execute(sql`
      SELECT id::text AS id, scheme_type::text AS scheme FROM agents WHERE tenant_id = ${tenant} AND parent_agent_id IS NULL`)).rows as Array<{ id: string; scheme: string }>)
      .map((row) => [row.id, row.scheme]));
    for (const [list, scheme] of [[part.commission, 'COMMISSION'], [part.sharing, 'SHARING'], [part.credit, 'CREDIT']] as const) {
      for (const row of list) {
        assert.equal(roots.get(row.agentId), scheme, `${row.username} is a root ${scheme} agent`);
        assert.ok(Number.isFinite(row.total) && Number.isFinite(row.pending), `${row.username} figures`);
      }
    }
  });
});
