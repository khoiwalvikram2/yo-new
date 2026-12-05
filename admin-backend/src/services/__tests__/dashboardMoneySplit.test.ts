/**
 * "Paid out by method" (dashboardOperations' direct and manual money) in "All whitelabels" mode: each whitelabel's
 * amounts are taken into the platform's currency before they are added, and a whitelabel that cannot be read or has
 * no usable rate is left out and named (dashboardOperations.leftOut). No database: the readers are stand-ins.
 *   node --test --import tsx src/services/__tests__/dashboardMoneySplit.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { moneySplit, type MoneySplitDeps } from '../dashboardOperationsService.js';
import { PLATFORM_TENANT } from '../dashboardCoreTotals.js';

const from = new Date('2026-11-30T18:30:00.000Z');
const to = new Date('2026-12-01T18:29:59.999Z');

function recording(currencies: Record<string, string> = { a: 'INR', b: 'USD' }, failing: string[] = []) {
  const reads: string[] = [];
  const deps: MoneySplitDeps = {
    whitelabels: async () => [{ id: 'a', name: 'Alpha Club' }, { id: 'b', name: 'Bravo Bet' }],
    currency: async tenant => (tenant === PLATFORM_TENANT ? 'INR' : currencies[tenant]),
    rate: async code => ({ INR: 80, USD: 1 } as Record<string, number>)[code],
    direct: async ({ tenant }) => {
      reads.push(`direct:${tenant}`);
      if (failing.includes(tenant)) throw new Error('Unavailable');
      return { depositVolume: 1000, withdrawalVolume: 600, depositCount: 1, withdrawalCount: 1 };
    },
    manual: async ({ tenant }) => {
      reads.push(`manual:${tenant}`);
      return { manualDepositVolume: 100, manualWithdrawalVolume: 40, manualDepositCount: 1, manualWithdrawalCount: 1 };
    },
  };
  return { deps, reads };
}

describe('dashboardOperations money split', () => {
  it('in core mode converts dollars into rupees before adding', async () => {
    const { deps } = recording();
    assert.deepEqual(await moneySplit({}, from, to, deps), {
      directDeposits: 1000 + 1000 * 80,
      manualDeposits: 100 + 100 * 80,
      directWithdrawals: 600 + 600 * 80,
      manualWithdrawals: 40 + 40 * 80,
      leftOut: [],
    });
  });

  it('in core mode leaves out and names a whitelabel whose read fails or whose currency has no rate', async () => {
    const failed = recording({ a: 'INR', b: 'INR' }, ['b']);
    assert.deepEqual(await moneySplit({}, from, to, failed.deps), {
      directDeposits: 1000, manualDeposits: 100, directWithdrawals: 600, manualWithdrawals: 40, leftOut: ['Bravo Bet'],
    });
    const noRate = recording({ a: 'INR', b: 'XYZ' });
    assert.deepEqual((await moneySplit({}, from, to, noRate.deps)).leftOut, ['Bravo Bet']);
    assert.ok(!noRate.reads.some(r => r.endsWith(':b')), 'b is not read');
  });

  it('for one whitelabel reads only it, as it is, and a failed read still fails', async () => {
    const { deps, reads } = recording({ a: 'INR', b: 'USD' }, ['b']);
    assert.deepEqual(await moneySplit({ tenant: 'a' }, from, to, deps), {
      directDeposits: 1000, manualDeposits: 100, directWithdrawals: 600, manualWithdrawals: 40, leftOut: [],
    });
    assert.deepEqual(reads.sort(), ['direct:a', 'manual:a']);
    await assert.rejects(moneySplit({ tenant: 'b' }, from, to, deps), /Unavailable/);
  });
});
