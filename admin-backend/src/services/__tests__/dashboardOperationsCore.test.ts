/**
 * dashboardOperations in "All whitelabels" (director core mode): the whole answer is read per whitelabel and added;
 * the platform's own accounts (tenant 'default') are left out, as the KPIs leave them out (owner, 2026-12-16). Money is taken into the platform's currency first; counts are
 * added as they are; a whitelabel that cannot be read or has no usable rate is left out of the money AND the counts
 * and named in leftOut, so no answer mixes "with X" and "without X". Events and draws awaiting settlement are
 * counted once even when two whitelabels bet on them. The per-tenant reader is a stand-in; the last tests run the
 * real readers against DATABASE_URL, read only.
 *   node --test --import tsx src/services/__tests__/dashboardOperationsCore.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildSchema, getNamedType, type GraphQLObjectType } from 'graphql';
import { typeDefs } from '@src/types/graphql.js';
import { getDashboardOperations, operationsReaders, type OperationsDeps } from '../dashboardOperationsService.js';
import { OPERATIONS_COUNTS, OPERATIONS_MONEY, OPERATIONS_DISTINCT, OPERATIONS_FIXED, addOperationsParts, type OperationsPart } from '../dashboardOperationsParts.js';
import { PLATFORM_TENANT } from '../dashboardCoreTotals.js';

const range = { dateFrom: '2026-11-30T18:30:00.000Z', dateTo: '2026-12-01T18:29:59.999Z' };
const now = new Date('2026-12-01T12:00:00.000Z');

/** One tenant's reads: money field i is (i + 1) x `unit` in its own currency, every count `count`. */
function part(unit: number, count: number, extra: Partial<OperationsPart> = {}): OperationsPart {
  return {
    money: Object.fromEntries(OPERATIONS_MONEY.map((key, i) => [key, (i + 1) * unit])) as OperationsPart['money'],
    counts: Object.fromEntries(OPERATIONS_COUNTS.map(key => [key, count])) as OperationsPart['counts'],
    flags: { creditPlayers: 0, cashPlayers: count, creditAgents: 0, gatewayEnabled: false, methodsEnabled: false },
    staleEvents: [],
    overdueMarkets: [],
    oldestPendingDepositAt: null,
    oldestPendingWithdrawalAt: null,
    ...extra,
  };
}

/** a keeps rupees, b dollars; the platform row (rupees) has a little of its own, which core mode must not read. */
function recording(currencies: Record<string, string> = { a: 'INR', b: 'USD' }, failing: string[] = []) {
  const reads: string[] = [];
  const parts: Record<string, OperationsPart> = { a: part(1000, 10), b: part(10, 3), [PLATFORM_TENANT]: part(1, 1) };
  const deps: OperationsDeps = {
    whitelabels: async () => [{ id: 'a', name: 'Alpha Club' }, { id: 'b', name: 'Bravo Bet' }],
    currency: async tenant => (tenant === PLATFORM_TENANT ? 'INR' : currencies[tenant]),
    rate: async code => ({ INR: 80, USD: 1 } as Record<string, number>)[code],
    warn: () => {},
    part: async (tenant, window) => {
      reads.push(tenant);
      assert.equal(window.from.toISOString(), range.dateFrom);
      assert.equal(window.to.toISOString(), range.dateTo);
      if (failing.includes(tenant)) throw new Error('Unavailable');
      return parts[tenant];
    },
  };
  return { deps, reads, parts };
}

describe('dashboardOperations in core mode', () => {
  it('sorts every field of the answer: money is each Float, every Int a count, a distinct count or a fixed setting', () => {
    const type = buildSchema(typeDefs).getType('DashboardOperations') as GraphQLObjectType;
    const fields = Object.values(type.getFields());
    const of = (name: string) => fields.filter(f => getNamedType(f.type).name === name).map(f => f.name).sort();
    assert.deepEqual([...OPERATIONS_MONEY].sort(), of('Float'));
    assert.deepEqual([...OPERATIONS_COUNTS, ...Object.keys(OPERATIONS_DISTINCT), ...OPERATIONS_FIXED].sort(), of('Int'));
  });

  it('converts each tenant\'s money into the platform currency, adds counts as they are, and keeps the settings', async () => {
    const { deps, reads } = recording();
    const ops = await getDashboardOperations({}, range, now, deps);
    assert.deepEqual(reads.sort(), ['a', 'b']);
    OPERATIONS_MONEY.forEach((key, i) => assert.equal(ops[key], (i + 1) * 1000 + (i + 1) * 10 * 80, key));
    for (const key of OPERATIONS_COUNTS) assert.equal(ops[key], 10 + 3, key);
    assert.equal(ops.onlineWindowMins, 10);
    assert.equal(ops.staleSportsHours, 24);
    assert.deepEqual(ops.leftOut, []);
  });

  it('leaves a whitelabel whose read fails out of the counts too: its pending requests are not counted', async () => {
    const { deps } = recording({ a: 'INR', b: 'USD' }, ['b']);
    const ops = await getDashboardOperations({}, range, now, deps);
    assert.deepEqual(ops.leftOut, ['Bravo Bet']);
    assert.equal(ops.pendingWithdrawalRequests, 10);
    assert.equal(ops.pendingWithdrawalAmount, part(1000, 0).money.pendingWithdrawalAmount);
    assert.equal(ops.onlineNow, 10);
  });

  it('leaves a whitelabel with no usable rate out of the counts too, without reading it', async () => {
    const { deps, reads } = recording({ a: 'INR', b: 'XYZ' });
    const ops = await getDashboardOperations({}, range, now, deps);
    assert.deepEqual(ops.leftOut, ['Bravo Bet']);
    assert.equal(ops.pendingDepositRequests, 10);
    assert.ok(!reads.includes('b'));
  });

  it('leaves the platform\'s own accounts out, as the KPIs do: only whitelabels are read', async () => {
    const { deps, reads } = recording();
    await getDashboardOperations({}, range, now, deps);
    assert.equal(reads.includes(PLATFORM_TENANT), false);
    deps.whitelabels = async () => [];
    reads.length = 0;
    const ops = await getDashboardOperations({}, range, now, deps);
    assert.deepEqual(reads, [], 'no whitelabel: nothing is read');
    assert.equal(ops.walletBalance, 0);
    assert.equal(ops.registeredToday, 0);
    assert.deepEqual(ops.leftOut, []);
  });

  it('counts an event or draw awaiting settlement once, though two whitelabels bet on it', async () => {
    const { deps, parts } = recording();
    parts.a = part(1000, 10, { staleEvents: ['e1', 'e2'], overdueMarkets: ['m1'] });
    parts.b = part(10, 3, { staleEvents: ['e2', 'e3'], overdueMarkets: ['m1', 'm2'] });
    const ops = await getDashboardOperations({}, range, now, deps);
    assert.equal(ops.staleSportsEvents, 3);
    assert.equal(ops.overdueMatkaMarkets, 2);
  });

  it('shows the credit and cash sections as the platform-wide flags did', async () => {
    const { deps, parts } = recording();
    // a is a credit whitelabel; b and the platform row have nothing: no cash players, gateway or methods.
    parts.a = part(1000, 0, { flags: { creditPlayers: 2, cashPlayers: 0, creditAgents: 1, gatewayEnabled: false, methodsEnabled: false } });
    parts.b = part(10, 0, { flags: { creditPlayers: 0, cashPlayers: 0, creditAgents: 0, gatewayEnabled: false, methodsEnabled: false } });
    parts[PLATFORM_TENANT] = part(1, 0, { flags: { creditPlayers: 0, cashPlayers: 0, creditAgents: 0, gatewayEnabled: false, methodsEnabled: false } });
    let ops = await getDashboardOperations({}, range, now, deps);
    assert.deepEqual([ops.showCredit, ops.showB2C], [true, false]);
    parts.b = part(10, 0, { flags: { creditPlayers: 0, cashPlayers: 0, creditAgents: 0, gatewayEnabled: true, methodsEnabled: false } });
    ops = await getDashboardOperations({}, range, now, deps);
    assert.deepEqual([ops.showCredit, ops.showB2C], [true, true]);
  });

  it('keeps the oldest pending request across whitelabels and ignores one with none', () => {
    const early = new Date('2026-12-01T03:00:00.000Z');
    const late = new Date('2026-12-01T09:00:00.000Z');
    const sum = addOperationsParts([
      { value: part(1, 1, { oldestPendingDepositAt: late, oldestPendingWithdrawalAt: null }), factor: 1 },
      { value: part(1, 1, { oldestPendingDepositAt: early, oldestPendingWithdrawalAt: late }), factor: 1 },
      { value: part(1, 1), factor: 1 },
    ]);
    assert.equal(sum.oldestPendingDepositAt?.toISOString(), early.toISOString());
    assert.equal(sum.oldestPendingWithdrawalAt?.toISOString(), late.toISOString());
    const none = addOperationsParts([{ value: part(1, 1), factor: 1 }]);
    assert.equal(none.oldestPendingDepositAt, null);
    assert.equal(none.oldestPendingWithdrawalAt, null);
  });

  it('answers the oldest pending times as ISO strings, null when nothing waits', async () => {
    const { deps, parts } = recording();
    parts.a = part(1000, 10, { oldestPendingWithdrawalAt: new Date('2026-12-01T05:30:00.000Z') });
    parts.b = part(10, 3, { oldestPendingWithdrawalAt: new Date('2026-12-01T04:00:00.000Z') });
    const ops = await getDashboardOperations({}, range, now, deps);
    assert.equal(ops.oldestPendingWithdrawalAt, '2026-12-01T04:00:00.000Z');
    assert.equal(ops.oldestPendingDepositAt, null);
    const own = await getDashboardOperations({ tenant: 'a' }, range, now, deps);
    assert.equal(own.oldestPendingWithdrawalAt, '2026-12-01T05:30:00.000Z');
  });

  it('fails rather than show zeros when nothing could be read', async () => {
    const { deps } = recording({ a: 'INR', b: 'USD' }, ['a', 'b']);
    await assert.rejects(getDashboardOperations({}, range, now, deps), /Alpha Club, Bravo Bet/);
  });

  it('for one whitelabel reads only it, as it is, and a failed read still fails', async () => {
    const { deps, reads } = recording({ a: 'INR', b: 'USD' }, ['b']);
    const ops = await getDashboardOperations({ tenant: 'a' }, range, now, deps);
    assert.deepEqual(reads, ['a']);
    assert.equal(ops.pendingWithdrawalAmount, part(1000, 0).money.pendingWithdrawalAmount);
    assert.deepEqual(ops.leftOut, []);
    await assert.rejects(getDashboardOperations({ tenant: 'b' }, range, now, deps), /Unavailable/);
  });
});

describe('dashboardOperations core mode against the database (read only)', { skip: !process.env.DATABASE_URL }, () => {
  it('with one whitelabel in the platform currency, the core answer is that whitelabel\'s own: the platform\'s rows are not read', async () => {
    const [only] = await operationsReaders.whitelabels();
    const core = await getDashboardOperations({}, range, now, { ...operationsReaders, whitelabels: async () => [only] });
    const own = await getDashboardOperations({ tenant: only.id }, range, now);
    assert.deepEqual(core, own);
    const { pool } = await import('@src/db/client.js');
    await pool.end().catch(() => {});
  });
});
