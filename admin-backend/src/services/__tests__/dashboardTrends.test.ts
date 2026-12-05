/**
 * dashboardTrends: the Overview's daily charts. In director core mode ("All whitelabels") they add every
 * whitelabel's days the way overviewKPIs adds its figures, so the charts and the headline agree: each whitelabel's
 * money is taken into the platform's currency first, and a whitelabel that cannot be read is left out and named
 * (dashboardTrendSeries.leftOut), never counted as nothing. Days are keyed in IST there, the zone the admin client
 * keys its chart days in.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getDashboardTrends, getDashboardTrendSeries, type DashboardTrendDeps } from '../dashboardService.js';
import { PLATFORM_TENANT } from '../dashboardCoreTotals.js';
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

/** Rates against USD: a dollar is 80 rupees. The platform counts in rupees. */
const RATES: Record<string, number> = { USD: 1, INR: 80 };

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

function recording(brands: Record<string, Brand> = BRANDS(), platform = 'INR') {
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
    whitelabels: async () => { calls.push({ read: 'whitelabels' }); return Object.keys(brands).map(id => ({ id, name: `Brand ${id.toUpperCase()}` })); },
    currency: async tenant => { calls.push({ read: 'currency', tenant }); return tenant === PLATFORM_TENANT ? platform : brand(tenant).currency; },
    rate: async code => RATES[code],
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
    // b's dollars are taken into rupees (x 80) before they are added; counts are added as they are.
    assert.deepEqual(withoutNgr(points), [
      { date: '2026-12-01', turnover: 17000, ggr: 16100, deposits: 13000, withdrawals: 2000, netDeposits: 11000, sportsGGR: 16100, casinoGGR: 0, matkaGGR: 0, activePlayers: 10, betCount: 12 },
      { date: '2026-12-02', turnover: 4500, ggr: 300, deposits: 0, withdrawals: 2400, netDeposits: -2400, sportsGGR: 0, casinoGGR: 300, matkaGGR: 0, activePlayers: 1, betCount: 6 },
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

  it('converts each whitelabel\'s money into the platform\'s currency before adding, as the headline does', async () => {
    const { deps } = recording();
    const [first] = await getDashboardTrends(undefined, undefined, range, deps);
    // 5,000 INR of brand a and 100 USD of brand b: 5,000 + 8,000 rupees. They used to be added raw: 5,100.
    assert.equal(first.deposits, 13000);
    assert.equal(first.activePlayers, 10);
    assert.equal(first.betCount, 12);
  });

  it('takes rupees into dollars when the platform counts in dollars', async () => {
    const { deps } = recording(BRANDS(), 'USD');
    const [first] = await getDashboardTrends(undefined, undefined, range, deps);
    assert.equal(first.deposits, 5000 / 80 + 100);
  });

  it('spreads net revenue so the days add up to GGR minus commission minus bonus, the headline\'s NGR', async () => {
    const brands = BRANDS();
    brands.b.currency = 'INR';
    const { deps } = recording(brands);
    const points = await getDashboardTrends(undefined, undefined, range, deps);
    // GGR 600, commission 40 + 20, bonus 10 + 30: NGR 500, and each day keeps its share of GGR.
    near(points.reduce((sum, p) => sum + p.ngr, 0), 500, 'NGR over the days');
    near(points[0].ngr, 250, '1 Dec');
    near(points[1].ngr, 250, '2 Dec');
  });

  it('converts commission and bonus too, so NGR is the converted GGR less the converted costs', async () => {
    const { deps } = recording();
    const points = await getDashboardTrends(undefined, undefined, range, deps);
    // GGR 16,400; commission 40 + 20 x 80; bonus 10 + 30 x 80.
    near(points.reduce((sum, p) => sum + p.ngr, 0), 16400 - 1640 - 2410, 'NGR over the days');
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

  it('leaves out and names a whitelabel whose currency cannot be read, instead of reading it as INR', async () => {
    const { deps, calls } = recording();
    const currency = deps.currency;
    deps.currency = async tenant => (tenant === 'b' ? Promise.reject(new Error('no config')) : currency(tenant));
    const series = await getDashboardTrendSeries(undefined, undefined, range, deps);
    assert.deepEqual(series.leftOut, ['Brand B']);
    assert.equal(calls.some(c => c.read === 'sports' && c.tenant === 'b'), false);
    assert.equal(series.days[0].deposits, 5000);
  });

  it('leaves out and names a whitelabel whose currency has no rate', async () => {
    const brands = BRANDS();
    brands.b.currency = 'XYZ';
    const { deps } = recording(brands);
    const series = await getDashboardTrendSeries(undefined, undefined, range, deps);
    assert.deepEqual(series.leftOut, ['Brand B']);
    assert.equal(series.days[0].deposits, 5000);
  });

  it('leaves out and names a whitelabel whose read fails, instead of counting it as nothing; the whitelabel path still fails', async () => {
    const { deps } = recording();
    const sports = deps.sports;
    deps.sports = async f => (f.tenant === 'b' ? Promise.reject(new Error('Unavailable')) : sports(f));
    const series = await getDashboardTrendSeries(undefined, undefined, range, deps);
    assert.deepEqual(series.leftOut, ['Brand B']);
    // None of b's figures stay: not its turnover, not its deposits, not its players.
    assert.equal(series.days[0].turnover, 1000);
    assert.equal(series.days[0].deposits, 5000);
    assert.equal(series.days[0].activePlayers, 7);
    await assert.rejects(getDashboardTrends('b', 'b', range, deps), /Unavailable/);
  });

  it('leaves a whitelabel out when its bonus read fails; for one whitelabel Bonus is named, never a silent 0', async () => {
    const { deps } = recording();
    deps.warnUnread = () => {};
    deps.bonus = async f => (f.tenant === 'b' ? Promise.reject(new Error('Unavailable')) : { totalRedeemed: 10 });
    const core = await getDashboardTrendSeries(undefined, undefined, range, deps);
    assert.deepEqual([core.leftOut, core.unread], [['Brand B'], []]);
    const series = await getDashboardTrendSeries('b', 'b', range, deps);
    assert.deepEqual(series.unread, ['Bonus']);
    near(series.days.reduce((sum, p) => sum + p.ngr, 0), 200 - 20, 'NGR without the bonus it could not read');
    // The bare days cannot say what they miss, so they refuse.
    await assert.rejects(getDashboardTrends('b', 'b', range, deps), /Bonus could not be read/);
  });

  it('commission it could not work out (a root agent failing) is named for one whitelabel and leaves it out in core mode', async () => {
    const { deps } = recording();
    deps.warnUnread = () => {};
    const commission = deps.commission;
    deps.commission = async (tenant, from, to, currency, unread) => {
      if (tenant === 'b') unread?.add('Commission', new Error('root agent r1 failed'));
      return commission(tenant, from, to, currency);
    };
    const core = await getDashboardTrendSeries(undefined, undefined, range, deps);
    assert.deepEqual([core.leftOut, core.unread], [['Brand B'], []]);
    assert.deepEqual((await getDashboardTrendSeries('b', 'b', range, deps)).unread, ['Commission']);
  });

  it('fails rather than show no days when no whitelabel could be read', async () => {
    const { deps } = recording();
    deps.players = async () => Promise.reject(new Error('Unavailable'));
    await assert.rejects(getDashboardTrendSeries(undefined, undefined, range, deps), /Brand A, Brand B/);
  });

  it('names nothing when every whitelabel was read', async () => {
    const { deps } = recording();
    assert.deepEqual((await getDashboardTrendSeries(undefined, undefined, range, deps)).leftOut, []);
  });

  it('has no days when there is no whitelabel', async () => {
    const { deps } = recording({});
    assert.deepEqual(await getDashboardTrendSeries(undefined, undefined, range, deps), { days: [], leftOut: [], unread: [] });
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

  it('keeps its own currency, needs no rate and leaves nothing out', async () => {
    const { deps, calls } = recording();
    deps.rate = async () => undefined;
    const series = await getDashboardTrendSeries('b', 'b', range, deps);
    assert.deepEqual([series.leftOut, series.unread], [[], []]);
    assert.equal(series.days.find(p => p.date === '2026-12-01')?.deposits, 100);
    assert.ok(!calls.some(c => c.read === 'currency' && c.tenant === PLATFORM_TENANT), 'the platform currency is not read');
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
