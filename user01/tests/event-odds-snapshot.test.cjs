// A match row shows prices for markets the odds socket never pushes (gamx 2026-12-15: rows like
// Bhutan v Maldives showed only locks), using the backend snapshot poller; the socket still wins when it pushes.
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
let socketMap = {};
const watched = [];
const noted = [];
const listeners = new Map();
const stubs = {
  [path.join(root, 'src/lib/hooks/useOddsSocket.ts')]: { useOddsSocket: () => socketMap },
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
const { useEventOdds } = loader(stubs, { window, document, localStorage })('src/components/nova/exchange-home/useEventOdds.ts');
test.afterEach(() => { cleanup(); socketMap = {}; watched.length = 0; noted.length = 0; listeners.clear(); });

const runner = (name, back, lay) => ({ runnerName: name, ex: { availableToBack: [{ price: back, size: 10 }], availableToLay: [{ price: lay, size: 20 }] } });
const market = (code, extra = {}) => ({ marketId: code, status: 'OPEN', inplay: true, runners: [runner('Bhutan', 3.55, 7), runner('Maldives', 1.02, 1.27)], ...extra });
const event = { eventId: 'db-1', eventCode: '36433403', eventName: 'Bhutan v Maldives', league: 'T20', startISO: '2026-12-15T03:30:00.000Z', primaryMarketCode: '1.266839196' };

test('a market the socket never pushes gets its prices from the snapshot poller', () => {
  const { result } = renderHook(() => useEventOdds(event, 3));
  assert.deepEqual(watched[0], { code: '1.266839196', live: false });
  assert.equal(result.current.loaded, false);
  act(() => listeners.get('1.266839196')(market('1.266839196')));
  assert.equal(result.current.loaded, true);
  assert.equal(result.current.pairs[0].back.price, 3.55);
  assert.equal(result.current.pairs[2].lay.price, 1.27);
  assert.equal(result.current.pairs[1], undefined);
  assert.equal(result.current.live, true, 'the snapshot says in-play');
  assert.ok(watched.some(w => w.live), 'an in-play market is then polled at the live rate');
});

test('a suspended snapshot keeps its prices but marks the row suspended', () => {
  const { result } = renderHook(() => useEventOdds(event, 3));
  act(() => listeners.get('1.266839196')(market('1.266839196', { status: 'SUSPENDED', inplay: false })));
  assert.equal(result.current.loaded, true);
  assert.equal(result.current.suspended, true);
});

test('a socket push is shown and tells the poller to stand back', () => {
  socketMap = { '1.266839196': market('1.266839196', { runners: [runner('Bhutan', 4.1, 4.3), runner('Maldives', 1.3, 1.31)] }) };
  const { result } = renderHook(() => useEventOdds(event, 3));
  assert.deepEqual(noted, ['1.266839196']);
  assert.equal(result.current.pairs[0].back.price, 4.1);
});

test('racing rows (no head-to-head market) are not polled', () => {
  renderHook(() => useEventOdds(event, 0));
  assert.equal(watched.length, 0);
});
