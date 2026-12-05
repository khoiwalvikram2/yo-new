/**
 * dashboardTrends: the Overview's daily charts. In director core mode ("All whitelabels") they add every
 * whitelabel's days the way overviewKPIs adds its figures, so the charts and the headline agree; days are keyed
 * in IST there, the zone the admin client keys its chart days in.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getDashboardTrends, type DashboardTrendDeps } from '../dashboardService.js';
import { getEffectiveTenantForDirector, shouldSkipTenantFiltering } from '@/domains/common/directorModeUtils.js';

/** 1 Dec 00:00 IST to 2 Dec 23:59:59.999 IST. In UTC it starts on 30 Nov. */
const range = { dateFrom: '2026-11-30T18:30:00.000Z', dateTo: '2026-12-02T18:29:59.999Z' };

type Game = { date: string; stakes: number; ggr: number; betCount: number };
interface Brand {
  currency: string;
  zone: string;
  sports?: Game[];
  casino?: Game[];
  matka?: Game[];
  money?: Array<{ date: string; deposits: number; withdrawals: number }>;
  players?: Array<{ date: string; activePlayers: number }>;
  commission?: number;
  bonus?: number;
}
type Call = { read: string; tenant?: string; whitelabelId?: string; currency?: string; tz?: string };

/** Brand a reads in INR, brand b in USD and keeps New York days. */
const BRANDS = (): Record<string, Brand> => ({
  a: {
    currency: 'INR',
    zone: 'Asia/Kolkata',
    sports: [{ date: '2026-12-01', stakes: 1000, ggr: 100, betCount: 10 }],
    casino: [{ date: '2026-12-02', stakes: 500, ggr: 300, betCount: 5 }],
    money: [{ date: '2026-12-01', deposits: 5000, withdrawals: 2000 }],
    players: [{ date: '2026-12-01', activePlayers: 7 }],
    commission: 40,
    bonus: 10,
  },
  b: {
    currency: 'USD',
    zone: 'America/New_York',
    sports: [{ date: '2026-12-01', stakes: 200, ggr: 200, betCount: 2 }],
    matka: [{ date: '2026-12-02', stakes: 50, ggr: 0, betCount: 1 }],
    money: [{ date: '2026-12-01', deposits: 100, withdrawals: 0 }, { date: '2026-12-02', deposits: 0, withdrawals: 30 }],
    players: [{ date: '2026-12-01', activePlayers: 3 }, { date: '2026-12-02', activePlayers: 1 }],
    commission: 20,
    bonus: 30,
  },
});

function recording(brands: Record<string, Brand> = BRANDS()) {
  const calls: Call[] = [];
  const brand = (tenant: string) => {
    const found = brands[tenant];
    if (!found) throw new Error(`no brand ${tenant}`);
    return found;
  };
  const game = (read: 'sports' | 'casino' | 'matka') => async (f: { tenant: string; whitelabelId: string; currency: string }) => {
    calls.push({ read, tenant: f.tenant, whitelabelId: f.whitelabelId, currency: f.currency });
    return brand(f.tenant)[read] ?? [];
  };
  const deps: DashboardTrendDeps = {
    whitelabels: async () => { calls.push({ read: 'whitelabels' }); return Object.keys(brands); },
    currency: async tenant => { calls.push({ read: 'currency', tenant }); return brand(tenant).currency; },
    timezone: async tenant => { calls.push({ read: 'timezone', tenant }); return brand(tenant).zone; },
    sports: game('sports'),
    casino: game('casino'),
    matka: game('matka'),
    money: async (tenant, _from, _to, tz) => { calls.push({ read: 'money', tenant, tz }); return brand(tenant).money ?? []; },
    players: async (tenant, _from, _to, tz) => { calls.push({ read: 'players', tenant, tz }); return brand(tenant).players ?? []; },
    commission: async (tenant, _from, _to, currency) => { calls.push({ read: 'commission', tenant, currency }); return brand(tenant).commission ?? 0; },
    bonus: async f => { calls.push({ read: 'bonus', tenant: f.tenant, whitelabelId: f.whitelabelId, currency: f.currency }); return { totalRedeemed: brand(f.tenant).bonus ?? 0 }; },
  };
  return { deps, calls };
}

const near = (actual: number, expected: number, what: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${what}: ${actual} is not ${expected}`);
const withoutNgr = <T extends { ngr: number }>(points: T[]) => points.map(({ ngr: _ngr, ...rest }) => rest);

describe('dashboardTrends in core mode (all whitelabels)', () => {
  it('adds every whitelabel\'s days, each read as its own whitelabel in its own base currency', async () => {
    const { deps, calls } = recording();
    const points = await getDashboardTrends(undefined, undefined, range, deps);
    assert.deepEqual(withoutNgr(points), [
      { date: '2026-12-01', turnover: 1200, ggr: 300, deposits: 5100, withdrawals: 2000, netDeposits: 3100, sportsGGR: 300, casinoGGR: 0, matkaGGR: 0, activePlayers: 10, betCount: 12 },
      { date: '2026-12-02', turnover: 550, ggr: 300, deposits: 0, withdrawals: 30, netDeposits: -30, sportsGGR: 0, casinoGGR: 300, matkaGGR: 0, activePlayers: 1, betCount: 6 },
    ]);
    for (const [id, currency] of [['a', 'INR'], ['b', 'USD']]) {
      for (const read of ['sports', 'casino', 'matka', 'bonus']) {
        const mine = calls.filter(c => c.read === read && c.tenant === id);
        assert.equal(mine.length, 1, `${read} read once for ${id}`);
        assert.equal(mine[0].whitelabelId, id, `${read} scoped to whitelabel ${id}`);
        assert.equal(mine[0].currency, currency, `${read} in ${id}'s base currency`);
      }
      assert.equal(calls.find(c => c.read === 'commission' && c.tenant === id)?.currency, currency);
    }
  });

  it('adds amounts as they are, with no conversion, exactly as the headline figures do', async () => {
    const { deps } = recording();
    const [first] = await getDashboardTrends(undefined, undefined, range, deps);
    // 5,000 INR of brand a and 100 USD of brand b: the headline's totalDeposits adds them the same way.
    assert.equal(first.deposits, 5100);
  });

  it('spreads net revenue so the days add up to GGR minus commission minus bonus, the headline\'s NGR', async () => {
    const { deps } = recording();
    const points = await getDashboardTrends(undefined, undefined, range, deps);
    // GGR 600, commission 40 + 20, bonus 10 + 30: NGR 500, and each day keeps its share of GGR.
    near(points.reduce((sum, p) => sum + p.ngr, 0), 500, 'NGR over the days');
    near(points[0].ngr, 250, '1 Dec');
    near(points[1].ngr, 250, '2 Dec');
  });

  it('keys days in IST, whatever zone a whitelabel keeps', async () => {
    const brands = BRANDS();
    // 30 Nov is the UTC (and New York) day the range starts on, but not an IST day inside it.
    brands.b.money = [{ date: '2026-11-30', deposits: 999, withdrawals: 0 }, ...(brands.b.money ?? [])];
    const { deps, calls } = recording(brands);
    const points = await getDashboardTrends(undefined, undefined, range, deps);
    assert.deepEqual(points.map(p => p.date), ['2026-12-01', '2026-12-02']);
    for (const read of ['money', 'players']) {
      assert.deepEqual(calls.filter(c => c.read === read).map(c => c.tz), ['Asia/Kolkata', 'Asia/Kolkata'], read);
    }
  });

  it('reads a whitelabel in INR when its currency cannot be read, as the headline does', async () => {
    const { deps, calls } = recording();
    const currency = deps.currency;
    deps.currency = async tenant => (tenant === 'b' ? Promise.reject(new Error('no config')) : currency(tenant));
    await getDashboardTrends(undefined, undefined, range, deps);
    assert.equal(calls.find(c => c.read === 'sports' && c.tenant === 'b')?.currency, 'INR');
  });

  it('counts a failed read as nothing, as the headline does, while the whitelabel path still fails', async () => {
    const { deps } = recording();
    const sports = deps.sports;
    deps.sports = async f => (f.tenant === 'b' ? Promise.reject(new Error('Unavailable')) : sports(f));
    const points = await getDashboardTrends(undefined, undefined, range, deps);
    assert.equal(points[0].turnover, 1000);
    assert.equal(points[0].deposits, 5100);
    await assert.rejects(getDashboardTrends('b', 'b', range, deps), /Unavailable/);
  });

  it('has no days when there is no whitelabel', async () => {
    const { deps } = recording({});
    assert.deepEqual(await getDashboardTrends(undefined, undefined, range, deps), []);
  });
});

describe('dashboardTrends for one whitelabel', () => {
  it('reads only that whitelabel, in its own currency and its own zone (not IST: review nit 13)', async () => {
    const brands = BRANDS();
    brands.b.money = [{ date: '2026-11-30', deposits: 999, withdrawals: 0 }, ...(brands.b.money ?? [])];
    const { deps, calls } = recording(brands);
    const points = await getDashboardTrends('b', 'b', range, deps);
    assert.ok(!calls.some(c => c.read === 'whitelabels'), 'no other whitelabel is listed');
    assert.ok(calls.every(c => c.tenant === 'b'), 'every read is scoped to b');
    assert.ok(calls.filter(c => c.currency).every(c => c.currency === 'USD'));
    assert.deepEqual(calls.filter(c => c.read === 'money').map(c => c.tz), ['America/New_York']);
    // The range starts on 30 Nov in New York, so that day stays.
    assert.deepEqual(points.map(p => p.date), ['2026-11-30', '2026-12-01', '2026-12-02']);
    // Commission 20 and bonus 30 on GGR 200: NGR 150.
    near(points.reduce((sum, p) => sum + p.ngr, 0), 150, 'NGR over the days');
  });
});

describe('who reaches core-mode trends', () => {
  const ctx = (roles: string[], directorMode?: string) => ({ user: { roles }, directorMode, tenant: 'own-brand' });
  it('only a super admin in core mode skips the tenant', () => {
    assert.equal(shouldSkipTenantFiltering(ctx(['Super Admin'], 'core')), true);
    assert.equal(shouldSkipTenantFiltering(ctx(['Super Admin'], 'whitelabel')), false);
  });
  it('a director or whitelabel admin asking for core mode stays in its own whitelabel', () => {
    for (const roles of [['Director'], ['Director Admin'], ['Whitelabel Admin']]) {
      assert.equal(shouldSkipTenantFiltering(ctx(roles, 'core')), false, roles[0]);
      assert.equal(getEffectiveTenantForDirector(ctx(roles, 'core')), null, roles[0]);
    }
  });
});
