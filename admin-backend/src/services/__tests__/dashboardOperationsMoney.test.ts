/**
 * dashboardOperations in "All whitelabels" (director core mode): every money figure (the paid-out split, the payout
 * queue's amounts, wallet balance, bonus, chips, the credit pool, settlement) is read per whitelabel in its own
 * currency and taken into the platform's currency before adding; a whitelabel that cannot be read or has no usable
 * rate is left out and named (leftOut). Counts are never converted. The per-whitelabel reader is a stand-in; the
 * last test runs the real count queries against DATABASE_URL (read only) to show the answer is wired to it.
 *   node --test --import tsx src/services/__tests__/dashboardOperationsMoney.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildSchema, getNamedType, getNullableType, type GraphQLObjectType } from 'graphql';
import { typeDefs } from '@src/types/graphql.js';
import { OPERATIONS_MONEY, coreOperationsMoney, getDashboardOperations, type OperationsMoney, type OperationsMoneyDeps } from '../dashboardOperationsService.js';
import { PLATFORM_TENANT } from '../dashboardCoreTotals.js';

const from = new Date('2026-11-30T18:30:00.000Z');
const to = new Date('2026-12-01T18:29:59.999Z');
const today = new Date('2026-11-30T18:30:00.000Z');

/** Every money figure of one whitelabel: field i is (i + 1) x `unit`, in that whitelabel's own currency. */
const figures = (unit: number) => Object.fromEntries(OPERATIONS_MONEY.map((key, i) => [key, (i + 1) * unit])) as OperationsMoney;

function recording(currencies: Record<string, string> = { a: 'INR', b: 'USD' }, failing: string[] = []) {
  const reads: string[] = [];
  const deps: OperationsMoneyDeps = {
    whitelabels: async () => [{ id: 'a', name: 'Alpha Club' }, { id: 'b', name: 'Bravo Bet' }],
    currency: async tenant => (tenant === PLATFORM_TENANT ? 'INR' : currencies[tenant]),
    rate: async code => ({ INR: 80, USD: 1 } as Record<string, number>)[code],
    money: async (tenant, f, t, d) => {
      reads.push(tenant);
      assert.deepEqual([f, t, d], [from, to, today], 'the period and the IST day are passed through');
      if (failing.includes(tenant)) throw new Error('Unavailable');
      return figures(tenant === 'a' ? 1000 : 10);
    },
  };
  return { deps, reads };
}

describe('dashboardOperations money in core mode', () => {
  it('names every money field of the answer: each Float of DashboardOperations, and no count', () => {
    const type = buildSchema(typeDefs).getType('DashboardOperations') as GraphQLObjectType;
    const fields = Object.values(type.getFields());
    const floats = fields.filter(f => getNamedType(f.type).name === 'Float').map(f => f.name).sort();
    assert.deepEqual([...OPERATIONS_MONEY].sort(), floats);
    assert.ok(fields.filter(f => getNamedType(getNullableType(f.type)).name === 'Int').length > 10, 'the counts are Ints');
  });

  it('takes the dollars into rupees before adding, field by field', async () => {
    const { deps } = recording();
    const money = await coreOperationsMoney(from, to, today, deps);
    OPERATIONS_MONEY.forEach((key, i) => assert.equal(money[key], (i + 1) * 1000 + (i + 1) * 10 * 80, key));
    assert.equal(money.pendingWithdrawalAmount, figures(1000).pendingWithdrawalAmount + figures(10).pendingWithdrawalAmount * 80);
    assert.deepEqual(money.leftOut, []);
  });

  it('leaves out and names a whitelabel whose read fails, instead of counting it as 0', async () => {
    const { deps } = recording({ a: 'INR', b: 'USD' }, ['b']);
    const money = await coreOperationsMoney(from, to, today, deps);
    assert.deepEqual({ ...money, leftOut: undefined }, { ...figures(1000), leftOut: undefined });
    assert.deepEqual(money.leftOut, ['Bravo Bet']);
  });

  it('leaves out and names a whitelabel whose currency has no rate, without reading it', async () => {
    const { deps, reads } = recording({ a: 'INR', b: 'XYZ' });
    const money = await coreOperationsMoney(from, to, today, deps);
    assert.equal(money.walletBalance, figures(1000).walletBalance);
    assert.deepEqual(money.leftOut, ['Bravo Bet']);
    assert.deepEqual(reads, ['a']);
  });

  it('fails rather than show zeros when no whitelabel could be read', async () => {
    const { deps } = recording({ a: 'INR', b: 'USD' }, ['a', 'b']);
    await assert.rejects(coreOperationsMoney(from, to, today, deps), /Alpha Club, Bravo Bet/);
  });

  it('the core answer carries these money figures and leftOut; its counts still come from the platform-wide reads', { skip: !process.env.DATABASE_URL }, async () => {
    const { deps } = recording();
    const now = new Date();
    const ops = await getDashboardOperations({}, { dateFrom: from.toISOString(), dateTo: to.toISOString() }, now, {
      ...deps,
      money: async tenant => {
        if (tenant === 'b') throw new Error('Unavailable');
        return figures(1000);
      },
    });
    for (const key of OPERATIONS_MONEY) assert.equal(ops[key], figures(1000)[key], key);
    assert.deepEqual(ops.leftOut, ['Bravo Bet']);
    assert.equal(typeof ops.onlineNow, 'number');
    assert.equal(ops.onlineWindowMins, 10);
    const { pool } = await import('@src/db/client.js');
    await pool.end().catch(() => {});
  });
});
