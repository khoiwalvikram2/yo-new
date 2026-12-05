import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getDashboardReportKPIs, type DashboardReportDeps } from '../dashboardService.js';
import { PLATFORM_TENANT } from '../dashboardCoreTotals.js';

const range = { dateFrom: '2026-10-01', dateTo: '2026-10-23' };
function recording() {
  const calls: Array<{ source: string; tenant?: string; from?: Date; to?: Date }> = [];
  const deps: DashboardReportDeps = {
    players: async (tenant, from, to) => { calls.push({ source: 'players', tenant, from, to }); return { activePlayers: 2, newPlayers: 1, totalPlayers: 7 }; },
    ledger: async args => { calls.push({ source: 'ledger', tenant: args.tenant, from: args.dateFrom, to: args.dateTo }); return { depositVolume: 100, withdrawalVolume: 40, depositCount: 3, withdrawalCount: 1 }; },
    manual: async args => { calls.push({ source: 'manual', tenant: args.tenant, from: args.dateFrom, to: args.dateTo }); return { manualDepositVolume: 30, manualWithdrawalVolume: 5, manualDepositCount: 1, manualWithdrawalCount: 1 }; },
    whitelabels: async () => { calls.push({ source: 'tenants' }); return [{ id: 'a', name: 'Alpha Club' }, { id: 'b', name: 'Bravo Bet' }]; },
    // The platform and both brands count in rupees unless a test says otherwise.
    currency: async tenant => ({ [PLATFORM_TENANT]: 'INR' } as Record<string, string>)[tenant] ?? 'INR',
    rate: async code => ({ INR: 80, USD: 1 } as Record<string, number>)[code],
  };
  return { deps, calls };
}
describe('Dashboard report-only reads', () => {
  it('an active player count reads only player statistics in the caller tenant and keeps the original date instants', async () => {
    const { deps, calls } = recording();
    assert.deepEqual(await getDashboardReportKPIs('brand', 'brand', range, new Set(['activePlayers']), deps), { activePlayers: 2 });
    assert.deepEqual(calls.map(c => c.source), ['players']); assert.equal(calls[0].tenant, 'brand');
    assert.equal(calls[0].from?.toISOString(), '2026-10-01T00:00:00.000Z'); assert.equal(calls[0].to?.toISOString(), '2026-10-23T00:00:00.000Z');
  });
  it('money totals combine completed request and manual amounts once without player or commission reads', async () => {
    const { deps, calls } = recording();
    assert.deepEqual(await getDashboardReportKPIs('brand', 'brand', range, new Set(['totalDeposits', 'totalWithdrawals', 'netDeposits']), deps), { totalDeposits: 130, totalWithdrawals: 45, netDeposits: 85 });
    assert.deepEqual(calls.map(c => c.source).sort(), ['ledger', 'manual']);
    assert.ok(calls.every(c => c.tenant === 'brand'));
  });
  it('mixed selections reuse each reader and return only the requested fields', async () => {
    const { deps, calls } = recording();
    assert.deepEqual(await getDashboardReportKPIs('brand', 'brand', range, new Set(['newPlayers', 'activePlayers', 'netDeposits']), deps), { newPlayers: 1, activePlayers: 2, netDeposits: 85 });
    assert.deepEqual(calls.map(c => c.source).sort(), ['ledger', 'manual', 'players']);
  });
  it('unknown, financial commission or non-GraphQL selections fall back without running partial reads', async () => {
    const { deps, calls } = recording();
    for (const fields of [undefined, new Set(['activePlayers', 'agentCommission']), new Set(['ggr'])]) assert.equal(await getDashboardReportKPIs('brand', 'brand', range, fields, deps), null);
    assert.deepEqual(await getDashboardReportKPIs('brand', 'brand', range, new Set(), deps), {});
    assert.equal(calls.length, 0);
  });
  it('core mode aggregates tenant-scoped reads across brands instead of reading one unscoped ledger', async () => {
    const { deps, calls } = recording();
    assert.deepEqual(await getDashboardReportKPIs(undefined, undefined, range, new Set(['activePlayers', 'totalDeposits']), deps), { activePlayers: 4, totalDeposits: 260 });
    for (const brand of ['a', 'b']) for (const source of ['players', 'ledger', 'manual']) assert.equal(calls.filter(c => c.tenant === brand && c.source === source).length, 1);
  });
  it('in core mode leaves out and names a brand whose read fails, as the complete service does; one whitelabel still fails', async () => {
    const { deps } = recording();
    const players = deps.players;
    deps.players = async (tenant, from, to) => (tenant === 'b' ? Promise.reject(new Error('Unavailable')) : players(tenant, from, to));
    assert.deepEqual(await getDashboardReportKPIs(undefined, undefined, range, new Set(['activePlayers', 'totalDeposits', 'leftOut']), deps),
      { activePlayers: 2, totalDeposits: 130, leftOut: ['Bravo Bet'] });
    await assert.rejects(getDashboardReportKPIs('b', 'b', range, new Set(['activePlayers']), deps), /Unavailable/);
  });
  it('in core mode converts a brand\'s money into the platform\'s currency; player counts are not converted', async () => {
    const { deps } = recording();
    deps.currency = async tenant => (tenant === 'b' ? 'USD' : 'INR');
    // a: 130 rupees of deposits; b: 130 dollars, 10,400 rupees.
    assert.deepEqual(await getDashboardReportKPIs(undefined, undefined, range, new Set(['activePlayers', 'totalDeposits', 'netDeposits', 'leftOut']), deps),
      { activePlayers: 4, totalDeposits: 130 + 130 * 80, netDeposits: 85 + 85 * 80, leftOut: [] });
  });
  it('in core mode leaves out and names a brand whose currency has no rate', async () => {
    const { deps } = recording();
    deps.currency = async tenant => (tenant === 'b' ? 'XYZ' : 'INR');
    assert.deepEqual(await getDashboardReportKPIs(undefined, undefined, range, new Set(['totalDeposits', 'leftOut']), deps), { totalDeposits: 130, leftOut: ['Bravo Bet'] });
  });
  it('an active count it could not read is named in unread for one whitelabel; in core mode that brand is left out', async () => {
    const { deps } = recording();
    deps.warnUnread = () => {};
    const players = deps.players;
    deps.players = async (tenant, from, to, unread) => {
      if (tenant !== 'a') unread?.add('Active players', new Error('Unavailable'));
      return players(tenant, from, to);
    };
    assert.deepEqual(await getDashboardReportKPIs('b', 'b', range, new Set(['activePlayers', 'unread']), deps), { activePlayers: 2, unread: ['Active players'] });
    assert.deepEqual(await getDashboardReportKPIs(undefined, undefined, range, new Set(['activePlayers', 'leftOut', 'unread']), deps),
      { activePlayers: 2, leftOut: ['Bravo Bet'], unread: [] });
  });
  it('answers leftOut as empty for one whitelabel', async () => {
    const { deps } = recording();
    assert.deepEqual(await getDashboardReportKPIs('brand', 'brand', range, new Set(['totalDeposits', 'leftOut']), deps), { totalDeposits: 130, leftOut: [] });
  });
  it('a later refresh reads current values and an empty platform returns zero counts', async () => {
    const { deps } = recording(); let active = 2;
    deps.players = async () => ({ activePlayers: active, newPlayers: 0, totalPlayers: 7 });
    assert.deepEqual(await getDashboardReportKPIs('brand', 'brand', range, new Set(['activePlayers']), deps), { activePlayers: 2 });
    active = 5;
    assert.deepEqual(await getDashboardReportKPIs('brand', 'brand', range, new Set(['activePlayers']), deps), { activePlayers: 5 });
    deps.whitelabels = async () => [];
    assert.deepEqual(await getDashboardReportKPIs(undefined, undefined, range, new Set(['activePlayers', 'totalDeposits']), deps), { activePlayers: 0, totalDeposits: 0 });
  });
});
