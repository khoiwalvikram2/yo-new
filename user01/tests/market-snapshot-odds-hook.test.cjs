// The event page's odds map gains snapshot quotes for markets the odds socket never pushes (gamx 2026-12-15);
// for every market the quote that arrived last is shown, so a socket push still replaces an older snapshot.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Event', 'localStorage']) {
  Object.defineProperty(globalThis, key, { configurable: true, value: key === 'window' ? dom.window : dom.window[key] });
}
const { renderHook, act, cleanup } = require('@testing-library/react');
const { loader } = require('./load-source.cjs');

const root = path.resolve(__dirname, '..');
const watched = [];
const noted = [];
const listeners = new Map();
const stubs = {
  [path.join(root, 'src/lib/marketOddsFeed.ts')]: {
    marketOddsPoller: {
      watch(code, live, listener) {
        watched.push({ code, live });
        listeners.set(code, listener);
        return () => { if (listeners.get(code) === listener) listeners.delete(code); };
      },
      noteSocket(code) { noted.push(code); },
    },
  },
};
let clock = 1_000;
const { useMarketSnapshotOdds } = loader(stubs, { window, document, localStorage, Date: { now: () => clock } })('src/lib/hooks/useMarketSnapshotOdds.ts');
test.afterEach(() => { cleanup(); watched.length = 0; noted.length = 0; listeners.clear(); });

const quote = (code, back) => ({ marketId: code, status: 'OPEN', runners: [{ ex: { availableToBack: [{ price: back }] } }] });

test('a market with no socket push takes the snapshot; other socket keys pass through untouched', () => {
  const socket = { 'fancy-36433403': { markets: [] } };
  const { result } = renderHook(() => useMarketSnapshotOdds(socket, ['1.1'], false));
  assert.deepEqual(watched, [{ code: '1.1', live: false }]);
  assert.equal(result.current['1.1'], undefined);
  act(() => listeners.get('1.1')(quote('1.1', 3.5)));
  assert.equal(result.current['1.1'].runners[0].ex.availableToBack[0].price, 3.5);
  assert.equal(result.current['fancy-36433403'], socket['fancy-36433403']);
});

test('whichever quote came last is shown, and a socket push is reported to the poller', () => {
  let socket = {};
  const { result, rerender } = renderHook(({ map }) => useMarketSnapshotOdds(map, ['1.1'], true), { initialProps: { map: socket } });
  clock = 2_000;
  act(() => listeners.get('1.1')(quote('1.1', 2.0)));
  clock = 3_000;
  socket = { '1.1': quote('1.1', 2.2) };
  rerender({ map: socket });
  assert.equal(result.current['1.1'].runners[0].ex.availableToBack[0].price, 2.2);
  assert.deepEqual(noted, ['1.1']);
  clock = 40_000;
  act(() => listeners.get('1.1')(quote('1.1', 2.4)));
  assert.equal(result.current['1.1'].runners[0].ex.availableToBack[0].price, 2.4);
});

test('a live page polls at the live rate', () => {
  renderHook(() => useMarketSnapshotOdds({}, ['1.1', '1.2'], true));
  assert.deepEqual(watched, [{ code: '1.1', live: true }, { code: '1.2', live: true }]);
});
