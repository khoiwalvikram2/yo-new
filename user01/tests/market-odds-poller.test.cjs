// Match lists poll the backend's odds snapshot for markets the odds socket does not push (gamx 2026-12-15:
// most rows showed only locks because the relay carries only cric01's markets).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./load-source.cjs');

const { createMarketOddsPoller } = loader({}, {})('src/lib/marketOddsPoller.ts');

function harness(answer = codes => codes.map(code => ({ marketId: code, status: 'OPEN' }))) {
  let clock = 0;
  let timers = [];
  const calls = [];
  const poller = createMarketOddsPoller({
    fetchMarkets: async codes => { calls.push([...codes]); return answer(codes); },
    now: () => clock,
    setTimer: (fn, ms) => { const timer = { at: clock + ms, fn }; timers.push(timer); return timer; },
    clearTimer: timer => { timers = timers.filter(t => t !== timer); },
    isHidden: () => false,
  });
  // Runs every timer that falls due, letting each batch's promise settle.
  async function advance(ms) {
    const end = clock + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const next = timers[0];
      if (!next || next.at > end) break;
      timers.shift();
      clock = next.at;
      next.fn();
      for (let i = 0; i < 5; i += 1) await Promise.resolve();
    }
    clock = end;
  }
  return { poller, calls, advance };
}

test('rows that mount together share one request, and each row gets its own market', async () => {
  const { poller, calls, advance } = harness();
  const seen = { a: [], b: [] };
  poller.watch('1.1', false, market => seen.a.push(market.marketId));
  poller.watch('1.2', true, market => seen.b.push(market.marketId));
  await advance(100);
  assert.deepEqual(calls, [['1.1', '1.2']]);
  assert.deepEqual(seen, { a: ['1.1'], b: ['1.2'] });
});

test('a live market is asked again every few seconds, a pre-match one every half minute', async () => {
  const { poller, calls, advance } = harness();
  poller.watch('1.live', true, () => {});
  poller.watch('1.pre', false, () => {});
  await advance(100);
  await advance(12_000);
  const asked = code => calls.filter(batch => batch.includes(code)).length;
  assert.equal(asked('1.live'), 4);
  assert.equal(asked('1.pre'), 1);
  await advance(20_000);
  assert.equal(asked('1.pre'), 2);
});

test('a market the socket is pushing is not polled until the socket goes quiet', async () => {
  const { poller, calls, advance } = harness();
  poller.watch('1.1', true, () => {});
  poller.noteSocket('1.1');
  await advance(10_000);
  assert.equal(calls.length, 0);
  await advance(10_000);
  assert.ok(calls.length >= 1);
});

test('nothing is asked once every row has gone, and a failed request does not stop the polling', async () => {
  let fail = true;
  const { poller, calls, advance } = harness(codes => {
    if (fail) throw new Error('offline');
    return codes.map(code => ({ marketId: code }));
  });
  const got = [];
  const stop = poller.watch('1.1', true, market => got.push(market.marketId));
  await advance(100);
  assert.equal(calls.length, 1);
  fail = false;
  await advance(15_000);
  assert.ok(got.length >= 1);
  stop();
  const before = calls.length;
  await advance(60_000);
  assert.equal(calls.length, before);
});

test('at most 60 markets go in one request', async () => {
  const { poller, calls, advance } = harness();
  for (let i = 0; i < 75; i += 1) poller.watch(`1.${i}`, false, () => {});
  await advance(100);
  assert.deepEqual(calls.map(batch => batch.length), [60, 15]);
});
