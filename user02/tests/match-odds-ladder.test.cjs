// Event page Match Odds: every runner row always has 3 back + 3 lay boxes in fixed columns. A ladder level the feed
// does not send is a locked box in its own column (owner 2026-12-15: "jisme odds nhi ha us particular odds box ko
// lock kro"), so a row with 2 back prices no longer slides its lay prices one column left.
// Back reads worst..best towards the middle (best back on the right), lay best..worst (best lay on the left).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Event', 'localStorage']) {
  Object.defineProperty(globalThis, key, { configurable: true, value: key === 'window' ? dom.window : dom.window[key] });
}
const React = require('react');
const { render, cleanup, fireEvent } = require('@testing-library/react');
const { loader } = require('./load-source.cjs');

const stubs = { 'react-i18next': { useTranslation: () => ({ t: (key, opts = {}) => opts.defaultValue ?? key }) } };
const load = loader(stubs, { window, document, localStorage, setInterval, clearInterval, setTimeout, clearTimeout });
const MatchOddsLayout = load('src/components/sport-event/MatchOddsLayout.tsx').default;
const h = React.createElement;
test.afterEach(() => cleanup());

const level = (price, size = 1000) => ({ price, size });
const runner = (selection, selectionId, back, lay) => ({
  selection, selectionId, back: 0, lay: 0, volume: 0,
  ex: { availableToBack: back.map(p => level(p)), availableToLay: lay.map(p => level(p)) },
});
const market = runners => ({ id: 'm1', name: 'Match Odds', type: 'match-odds', marketType: 'exchange', status: 'active', odds: runners });

function rows(runners, onOddsClick = () => {}) {
  const { container } = render(h(MatchOddsLayout, { market: market(runners), event: {}, betSlip: null, myBets: [], onOddsClick }));
  return [...container.querySelectorAll('.nova-ev-runner')].map(row => [...row.querySelectorAll('.nova-ev-odd')]);
}
const show = box => (box.getAttribute('data-locked') === 'true' ? 'lock' : (box.textContent.match(/\d+\.\d\d/) ?? ['?'])[0]);

test('two back prices: the outer back column is locked and every lay price stays in its own column', () => {
  const [full, short] = rows([
    runner('Sri Lanka W', 1, [34, 30, 28], [36, 42, 46]),
    runner('Australia W', 2, [1.02, 1.01], [1.03, 1.04, 1.05]),
  ]);
  assert.deepEqual(full.map(show), ['28.00', '30.00', '34.00', '36.00', '42.00', '46.00']);
  assert.deepEqual(short.map(show), ['lock', '1.01', '1.02', '1.03', '1.04', '1.05']);
  assert.ok(short[0].classList.contains('is-back'));
  assert.ok(short[2].classList.contains('is-main') && short[3].classList.contains('is-main'));
});

test('one lay price: the two outer lay columns are locked', () => {
  const [row] = rows([runner('A', 1, [2.0, 1.98, 1.96], [2.02])]);
  assert.deepEqual(row.map(show), ['1.96', '1.98', '2.00', '2.02', 'lock', 'lock']);
  assert.ok(row[4].classList.contains('is-lay') && row[5].classList.contains('is-lay'));
});

test('a side with no prices is three locks, never made-up prices', () => {
  const [row] = rows([runner('A', 1, [], [3.5, 3.6])]);
  assert.deepEqual(row.map(show), ['lock', 'lock', 'lock', '3.50', '3.60', 'lock']);
});

test('more than three levels: the best three of each side are shown', () => {
  const clicks = [];
  const [row] = rows([runner('A', 1, [1.5, 1.6, 1.7, 1.8], [2.3, 2.0, 2.2, 2.1])], (team, odds, type) => clicks.push([type, odds]));
  assert.deepEqual(row.map(show), ['1.60', '1.70', '1.80', '2.00', '2.10', '2.20']);
  fireEvent.click(row[2]);
  fireEvent.click(row[3]);
  assert.deepEqual(clicks, [['back', 1.8], ['lay', 2.0]]);
});

test('a locked box opens no bet slip', () => {
  const clicks = [];
  const [row] = rows([runner('A', 1, [1.02, 1.01], [1.03])], () => clicks.push(1));
  fireEvent.click(row[0]);
  fireEvent.click(row[5]);
  assert.equal(clicks.length, 0);
});
