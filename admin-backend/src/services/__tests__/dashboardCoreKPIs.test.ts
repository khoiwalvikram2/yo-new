/**
 * overviewKPIs in "All whitelabels" (director core mode): two whitelabels, one keeping rupees and one dollars, are
 * added in the platform's currency (rupees here) at the server's rates; counts are never converted; a whitelabel
 * whose figures cannot be read is left out and named instead of counting as 0. No database: the per-whitelabel
 * reader is a stand-in.
 *   node --test --import tsx src/services/__tests__/dashboardCoreKPIs.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getDashboardKPIs, type DashboardKPIDeps, type DashboardKPIs } from '../dashboardService.js';
import { PLATFORM_TENANT } from '../dashboardCoreTotals.js';

const range = { dateFrom: '2026-11-30T18:30:00.000Z', dateTo: '2026-12-02T18:29:59.999Z' };

/** One whitelabel's KPIs as the per-whitelabel reader gives them: every figure in that whitelabel's own currency. */
function kpis(scale: number, counts: number, id: string): DashboardKPIs {
  const money = (n: number) => n * scale;
  return {
    turnover: money(1000), sportsTurnover: money(600), casinoTurnover: money(300), matkaTurnover: money(100),
    ggr: money(200), ngr: money(150), liquidity: money(1000), exposure: money(50),
    unmatchedOrders: 0, upcomingDrawCutoffs: 0, jackpotStatus: 'Stable',
    alerts: [{ id: `${id}-alert`, level: 'info', message: 'pending', at: '2026-12-01T00:00:00.000Z' }],
    approvalsPending: [{ id: `${id}-w-1`, domain: 'withdrawals', action: 'review', resourceId: '1', requestedAt: '2026-12-01T00:00:00.000Z' }],
    auditSpotlight: [],
    totalDeposits: money(500), totalWithdrawals: money(200), netDeposits: money(300),
    sportsGGR: money(120), casinoGGR: money(60), matkaGGR: money(20), bonusGGR: money(50),
    activePlayers: counts * 4, newPlayers: counts, totalPlayers: counts * 10,
    totalBets: counts * 7, sportsBets: counts * 4, casinoBets: counts * 2, matkaBets: counts,
    agentCommission: money(40), bonusPayouts: money(10),
    totalSettlement: money(80), liveSettlement: money(20), liveCommission: money(40), totalCommission: money(30),
    ftd: money(90), ftdCount: counts * 2,
    ltv: 1, arpu: 1, arppu: 1, conversionRate: 1, retentionRate: 1, churnRate: 1, dauMauRatio: 1,
    avgSessionDuration: 0, avgBetSize: 1, winRate: 1, riskScore: 0, complianceScore: 0,
    revenueGrowth: 0, playerGrowth: 0, depositGrowth: 0, totalSessions: counts, avgSessionsPerUser: 1, bounceRate: 0,
  };
}

/** Brand a keeps rupees (its figures as given), brand b keeps dollars (one hundredth of a's, and 1 count each). */
function recording(failing: string[] = []) {
  const reads: Array<{ tenant: string; currency: string; from: string; to: string }> = [];
  const currencies: Record<string, string> = { [PLATFORM_TENANT]: 'INR', a: 'INR', b: 'USD' };
  const deps: DashboardKPIDeps = {
    whitelabels: async () => [{ id: 'a', name: 'Alpha Club' }, { id: 'b', name: 'Bravo Bet' }],
    currency: async tenant => currencies[tenant],
    rate: async code => ({ INR: 83, USD: 1 } as Record<string, number>)[code],
    kpis: async (tenant, currency, from, to) => {
      reads.push({ tenant, currency, from: from.toISOString(), to: to.toISOString() });
      if (failing.includes(tenant)) throw new Error('Casino figures unavailable');
      return tenant === 'a' ? kpis(1, 10, 'a') : kpis(0.01, 1, 'b');
    },
  };
  return { deps, reads };
}

const near = (actual: number, expected: number, what: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${what}: ${actual} is not ${expected}`);

describe('overviewKPIs in core mode (all whitelabels)', () => {
  it('reads each whitelabel in its own currency over the asked window', async () => {
    const { deps, reads } = recording();
    await getDashboardKPIs(undefined, undefined, range, deps);
    assert.deepEqual(reads, [
      { tenant: 'a', currency: 'INR', from: range.dateFrom, to: range.dateTo },
      { tenant: 'b', currency: 'USD', from: range.dateFrom, to: range.dateTo },
    ]);
  });

  it('converts dollars into rupees at the server\'s rate before adding; counts are added as they are', async () => {
    const { deps } = recording();
    const k = await getDashboardKPIs(undefined, undefined, range, deps);
    // b's 10 USD of turnover is 830 INR: 1000 + 830. Before, the two were added raw: 1010.
    near(k.turnover, 1830, 'turnover');
    near(k.ggr, 200 + 2 * 83, 'ggr');
    near(k.totalDeposits, 500 + 5 * 83, 'totalDeposits');
    near(k.netDeposits, 300 + 3 * 83, 'netDeposits');
    near(k.exposure, 50 + 0.5 * 83, 'exposure');
    near(k.ftd, 90 + 0.9 * 83, 'ftd');
    near(k.totalSettlement, 80 + 0.8 * 83, 'totalSettlement');
    assert.equal(k.activePlayers, 44);
    assert.equal(k.totalPlayers, 110);
    assert.equal(k.totalBets, 77);
    assert.equal(k.ftdCount, 22);
    assert.deepEqual(k.leftOut, []);
  });

  it('works the platform\'s net revenue and averages out of the converted figures', async () => {
    const { deps } = recording();
    const k = await getDashboardKPIs(undefined, undefined, range, deps);
    const ggr = 200 + 2 * 83;
    // NGR is the cash GGR: GGR less the bonus-bet GGR (owner 2026-12-14).
    const ngr = ggr - (50 + 0.5 * 83);
    near(k.ngr, ngr, 'ngr');
    near(k.arpu, ngr / 44, 'arpu');
    near(k.avgBetSize, (1000 + 10 * 83) / 77, 'avgBetSize');
    assert.deepEqual(k.approvalsPending.map(a => a.id), ['a-w-1', 'b-w-1']);
  });

  it('leaves out a whitelabel whose figures cannot be read and names it, instead of counting it as 0', async () => {
    const { deps } = recording(['b']);
    const k = await getDashboardKPIs(undefined, undefined, range, deps);
    near(k.turnover, 1000, 'turnover is a\'s alone');
    assert.equal(k.activePlayers, 40);
    assert.deepEqual(k.leftOut, ['Bravo Bet']);
    assert.deepEqual(k.alerts.map(a => a.id), ['a-alert']);
  });

  it('leaves out and names a whitelabel whose currency has no rate', async () => {
    const { deps, reads } = recording();
    deps.rate = async code => (code === 'INR' ? 83 : undefined);
    const k = await getDashboardKPIs(undefined, undefined, range, deps);
    near(k.turnover, 1000, 'turnover');
    assert.deepEqual(k.leftOut, ['Bravo Bet']);
    assert.deepEqual(reads.map(r => r.tenant), ['a']);
  });

  it('fails rather than show zeros when no whitelabel could be read', async () => {
    const { deps } = recording(['a', 'b']);
    await assert.rejects(getDashboardKPIs(undefined, undefined, range, deps), /Alpha Club, Bravo Bet/);
  });

  it('gives zeros and leaves nothing out when there is no whitelabel at all', async () => {
    const { deps } = recording();
    deps.whitelabels = async () => [];
    const k = await getDashboardKPIs(undefined, undefined, range, deps);
    assert.equal(k.turnover, 0);
    assert.equal(k.activePlayers, 0);
    assert.deepEqual(k.leftOut, []);
  });
});
