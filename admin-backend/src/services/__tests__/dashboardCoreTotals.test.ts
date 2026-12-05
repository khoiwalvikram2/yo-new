/**
 * "All whitelabels" (director core mode) adds like with like: every whitelabel is read in its own base currency and
 * its money is taken into the platform's base currency at the Currency Management page's rates before anything is
 * added (amount / from.exchangeRate * to.exchangeRate, the admin client's own conversion). A whitelabel that cannot
 * be read, or whose currency has no usable rate, is left out and named, never counted as 0.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PLATFORM_TENANT, readEveryWhitelabel, type CoreDeps } from '../dashboardCoreTotals.js';

/** Rates against USD, as the built-in list has them. */
const RATES: Record<string, number | undefined> = { USD: 1, INR: 83, EUR: 0.92 };

function deps(currencies: Record<string, string>, rates = RATES): CoreDeps & { reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    whitelabels: async () => Object.keys(currencies).filter(id => id !== PLATFORM_TENANT).map(id => ({ id, name: `${id.toUpperCase()} Club` })),
    currency: async tenant => {
      const code = currencies[tenant];
      if (!code) throw new Error(`no config for ${tenant}`);
      return code;
    },
    rate: async code => rates[code],
  };
}

const near = (actual: number, expected: number, what: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what}: ${actual} is not ${expected}`);

describe('readEveryWhitelabel', () => {
  it('reads each whitelabel in its own currency and gives the factor into the platform currency', async () => {
    const d = deps({ [PLATFORM_TENANT]: 'INR', a: 'INR', b: 'USD' });
    const read = await readEveryWhitelabel(d, async (tenant, currency) => `${tenant}:${currency}`);
    assert.deepEqual(read.leftOut, []);
    assert.deepEqual(read.parts.map(p => [p.whitelabel.id, p.value, p.factor]), [['a', 'a:INR', 1], ['b', 'b:USD', 83]]);
  });

  it('takes the target from the platform row, so a USD platform divides rupees by the rupee rate', async () => {
    const d = deps({ [PLATFORM_TENANT]: 'USD', a: 'INR', b: 'EUR' });
    const read = await readEveryWhitelabel(d, async () => 1);
    near(read.parts[0].factor, 1 / 83, 'INR to USD');
    near(read.parts[1].factor, 1 / 0.92, 'EUR to USD');
  });

  it('needs no rate for a whitelabel already in the platform currency', async () => {
    const d = deps({ [PLATFORM_TENANT]: 'INR', a: 'INR' }, {});
    const read = await readEveryWhitelabel(d, async () => 'ok');
    assert.deepEqual(read.parts.map(p => p.factor), [1]);
    assert.deepEqual(read.leftOut, []);
  });

  it('leaves out and names a whitelabel whose currency has no usable rate, without reading it', async () => {
    for (const rate of [undefined, 0, -2, Number.NaN, Number.POSITIVE_INFINITY]) {
      const d = deps({ [PLATFORM_TENANT]: 'INR', a: 'INR', b: 'XYZ' }, { ...RATES, XYZ: rate });
      const read = await readEveryWhitelabel(d, async tenant => { d.reads.push(tenant); return tenant; });
      assert.deepEqual(read.parts.map(p => p.whitelabel.id), ['a'], String(rate));
      assert.deepEqual(read.leftOut, ['B Club'], String(rate));
      assert.deepEqual(d.reads, ['a'], `${rate}: b is not read`);
    }
  });

  it('leaves out every other currency when the platform currency itself has no rate', async () => {
    const d = deps({ [PLATFORM_TENANT]: 'XYZ', a: 'INR', b: 'XYZ' });
    const read = await readEveryWhitelabel(d, async () => 1);
    assert.deepEqual(read.parts.map(p => p.whitelabel.id), ['b']);
    assert.deepEqual(read.leftOut, ['A Club']);
  });

  it('leaves out and names a whitelabel whose currency or figures cannot be read, never guessing INR or 0', async () => {
    // b's app config cannot be read (it used to be read as INR); c's casino figures fail (they used to count as 0).
    const d = deps({ [PLATFORM_TENANT]: 'INR', a: 'INR', c: 'INR' });
    d.whitelabels = async () => ['a', 'b', 'c'].map(id => ({ id, name: `${id.toUpperCase()} Club` }));
    const read = await readEveryWhitelabel(d, async tenant => {
      if (tenant === 'c') throw new Error('Casino figures unavailable');
      return tenant;
    });
    assert.deepEqual(read.parts.map(p => p.value), ['a']);
    assert.deepEqual(read.leftOut, ['B Club', 'C Club']);
  });

  it('fails when no whitelabel could be read: there is nothing true to show', async () => {
    const d = deps({ [PLATFORM_TENANT]: 'INR', a: 'INR', b: 'INR' });
    await assert.rejects(readEveryWhitelabel(d, async () => { throw new Error('down'); }), /A Club, B Club/);
  });

  it('fails loudly when the platform currency cannot be read', async () => {
    const d = deps({ a: 'INR' });
    await assert.rejects(readEveryWhitelabel(d, async () => 1), /no config for default/);
  });

  it('has nothing to read and nothing left out when there is no whitelabel', async () => {
    const d = deps({});
    assert.deepEqual(await readEveryWhitelabel(d, async () => 1), { parts: [], leftOut: [] });
  });
});
