// A bookmaker market shows the player's book under each runner, as Match Odds does: what the player wins or loses
// if that runner wins, and "now → after" while the bet slip holds a stake on the market (owner 2026-12-13: the
// player panel must show the bookmaker book too). Fancy lines keep their own exposure and Book button.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Event', 'localStorage']) {
  Object.defineProperty(globalThis, key, { configurable: true, value: key === 'window' ? dom.window : dom.window[key] });
}
const React = require('react');
const { render, cleanup } = require('@testing-library/react');
const { loader } = require('./load-source.cjs');

const root = path.resolve(__dirname, '..');
const stubs = {
  [path.join(root, 'src/components/sport-event/FancyBookDisplay.tsx')]: { __esModule: true, default: () => null },
};
const load = loader(stubs, { window, document, localStorage });
const StandardMarketLayout = load('src/components/sport-event/StandardMarketLayout.tsx').default;
const h = React.createElement;
test.afterEach(() => cleanup());

const market = {
  id: 'uuid-bm', name: 'Bookmaker', type: 'bookmaker', marketType: 'bookmaker', status: 'active', marketCode: '43922572',
  odds: [
    { selection: 'South Africa', selectionId: '47502600', back: 1.18, lay: 1.2, volume: 0 },
    { selection: 'Bangladesh', selectionId: '47502601', back: 4.5, lay: 5, volume: 0 },
  ],
};
// The open bets as useOpenBets hands them over (decimal odds, as exchange bets are stored).
const bets = [
  { id: 'b1', marketId: 'uuid-bm', market: 'Bookmaker', selectionId: '47502600', selection: 'South Africa', type: 'back', odds: 1.18, stake: 1000 },
  { id: 'b2', marketId: 'uuid-bm', market: 'Bookmaker', selectionId: '47502601', selection: 'Bangladesh', type: 'lay', odds: 1.25, stake: 200 },
  // another market of the event: never part of this book
  { id: 'b3', marketId: 'uuid-mo', market: 'Match Odds', selectionId: '47502600', selection: 'South Africa', type: 'back', odds: 2, stake: 999 },
];
const slip = (stake, extra = {}) => ({ team: 'South Africa', odds: 1.2, type: 'back', market: 'Bookmaker', teamIndex: 0, stake, buttonId: 'Bookmaker-0-back-1.2', marketId: 'uuid-bm', selectionId: '47502600', marketType: 'bookmaker', ...extra });

const rows = container => [...container.querySelectorAll('[data-market-row]')];
const book = row => [...row.querySelectorAll('[data-runner-book] [data-book-amount]')].map(amount => ({
  text: amount.textContent,
  tone: amount.classList.contains('text-rose-500') ? 'loss' : amount.classList.contains('text-emerald-500') ? 'profit' : 'none',
}));

test('each runner shows what the player wins or loses if it wins', () => {
  const { container } = render(h(StandardMarketLayout, { market, myBets: bets, betSlip: null, onOddsClick: () => {} }));
  const [sa, ban] = rows(container);
  // South Africa wins: the back wins 1000 x 0.18 = 180, the lay on Bangladesh keeps its 200 stake.
  assert.deepEqual(book(sa), [{ text: 'Profit ₹380.00', tone: 'profit' }]);
  // Bangladesh wins: the back loses its 1000, the lay pays 200 x 0.25 = 50.
  assert.deepEqual(book(ban), [{ text: 'Loss ₹1,050.00', tone: 'loss' }]);
});

test('a stake in the bet slip shows the book now and after the bet', () => {
  const { container } = render(h(StandardMarketLayout, { market, myBets: bets, betSlip: slip(500), onOddsClick: () => {} }));
  const [sa, ban] = rows(container);
  assert.deepEqual(book(sa).map(amount => amount.text), ['Profit ₹380.00', 'Profit ₹480.00']);
  assert.deepEqual(book(ban).map(amount => amount.text), ['Loss ₹1,050.00', 'Loss ₹1,550.00']);
  assert.match(sa.querySelector('[data-runner-book]').textContent, /→/);
});

test('a new stake in the open slip updates the book', () => {
  const { container, rerender } = render(h(StandardMarketLayout, { market, myBets: bets, betSlip: slip(500), onOddsClick: () => {} }));
  rerender(h(StandardMarketLayout, { market, myBets: bets, betSlip: slip(1000), onOddsClick: () => {} }));
  assert.deepEqual(book(rows(container)[0]).map(amount => amount.text), ['Profit ₹380.00', 'Profit ₹580.00']);
});

test('a slip with no bets yet shows the book the bet would make', () => {
  const { container } = render(h(StandardMarketLayout, { market, myBets: [], betSlip: slip(500), onOddsClick: () => {} }));
  const [sa, ban] = rows(container);
  assert.deepEqual(book(sa).map(amount => amount.text), ['₹0.00', 'Profit ₹100.00']);
  assert.deepEqual(book(ban).map(amount => amount.text), ['₹0.00', 'Loss ₹500.00']);
});

test('no book without bets or a slip on this market', () => {
  const other = render(h(StandardMarketLayout, { market, myBets: [bets[2]], betSlip: slip(500, { marketId: 'uuid-mo', market: 'Match Odds' }), onOddsClick: () => {} }));
  assert.equal(other.container.querySelectorAll('[data-runner-book]').length, 0);
  cleanup();
  const none = render(h(StandardMarketLayout, { market, myBets: [], betSlip: null, onOddsClick: () => {} }));
  assert.equal(none.container.querySelectorAll('[data-runner-book]').length, 0);
});

// The live event page names a market by its provider code (user-backend sends marketId: marketCode), while the open
// bets carry the market's DB id: the book must still find the market's bets (live 2026-12-13: no book showed).
test('the book shows when the page names the market by its provider code and the bets by their DB id', () => {
  const live = { ...market, id: '43922572', marketCode: '43922572' };
  const { container } = render(h(StandardMarketLayout, { market: live, myBets: bets, betSlip: null, onOddsClick: () => {} }));
  const [sa, ban] = rows(container);
  assert.deepEqual(book(sa), [{ text: 'Profit ₹380.00', tone: 'profit' }]);
  assert.deepEqual(book(ban), [{ text: 'Loss ₹1,050.00', tone: 'loss' }]);
});

test('a slip named by the provider code adds to the book of bets named by their DB id', () => {
  const live = { ...market, id: '43922572', marketCode: '43922572' };
  const { container } = render(h(StandardMarketLayout, { market: live, myBets: bets, betSlip: slip(500, { marketId: '43922572' }), onOddsClick: () => {} }));
  const [sa] = rows(container);
  assert.deepEqual(book(sa).map(amount => amount.text), ['Profit ₹380.00', 'Profit ₹480.00']);
});

test('a fancy line keeps its exposure and Book button, and no runner book', () => {
  const fancy = {
    id: 'uuid-f', name: 'Fancy', type: 'fancy', marketType: 'fancy', status: 'active',
    odds: [{ selection: '10 Over SA', selectionId: 'f1', back: 58, lay: 56, volume: 0, fancyData: { status1: '', bs1: 100, ls1: 100 } }],
  };
  const fancyBets = [{ id: 'f', marketId: 'uuid-f', market: 'Fancy', selectionId: 'f1', selection: '10 Over SA', type: 'back', odds: 58, stake: 100, oddsSize: 100 }];
  const { container } = render(h(StandardMarketLayout, { market: fancy, myBets: fancyBets, betSlip: null, onOddsClick: () => {} }));
  const line = container.querySelector('.nova-ev-line-book');
  assert.ok(line, 'the fancy exposure line is there');
  assert.match(line.textContent, /₹100\.00/);
  assert.ok([...line.querySelectorAll('button')].some(button => /Book/.test(button.textContent)));
  assert.equal(container.querySelectorAll('[data-runner-book]').length, 0);
});
