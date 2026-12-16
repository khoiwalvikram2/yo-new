// A bookmaker market from the DB (type 'bookmaker') shows the odds socket's live prices for its market code, locks a
// suspended runner, and sends the bet slip a bookmaker leg (owner 2026-12-04: bookmaker must show).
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

const root = path.resolve(__dirname, '..');
const stubs = {
  'react-i18next': { useTranslation: () => ({ t: (key, opts = {}) => opts.defaultValue ?? key }) },
  [path.join(root, 'src/components/sport-event/MarketHeader.tsx')]: { __esModule: true, default: () => null },
};
const load = loader(stubs, { window, document, localStorage });
const MarketCard = load('src/components/sport-event/MarketCard.tsx').default;
const h = React.createElement;
test.afterEach(() => cleanup());

// The odds socket's room for market code 43922572 on 2026-12-04 (South Africa v Bangladesh, Bookmaker 0 Commission).
const live = {
  marketId: '43922572', marketName: 'Bookmaker 0 Commission', status: 'OPEN', type: 'bookmaker', snapshotAvailable: true,
  runners: [
    { selectionId: '47502600', runnerName: 'South Africa', status: 'ACTIVE', ex: {
      availableToBack: [{ price: 1.16, rate: 16, size: 200000 }, { price: 1.17, rate: 17, size: 200000 }, { price: 1.18, rate: 18, size: 200000 }],
      availableToLay: [{ price: 1.2, rate: 20, size: 200000 }, { price: 1.21, rate: 21, size: 200000 }, { price: 1.22, rate: 22, size: 200000 }],
    } },
    { selectionId: '47502601', runnerName: 'Bangladesh', status: 'SUSPENDED', ex: { availableToBack: [], availableToLay: [] } },
  ],
};
// What adaptSportsEventDetailToUi makes of the DB market row.
const market = {
  id: 'uuid-bm', name: 'Bookmaker 0 Commission', type: 'bookmaker', marketType: 'bookmaker', status: 'active', marketCode: '43922572',
  odds: [
    { selection: 'South Africa', selectionId: '47502600', back: 0, lay: 0, volume: 0 },
    { selection: 'Bangladesh', selectionId: '47502601', back: 0, lay: 0, volume: 0 },
  ],
};
const event = { id: 'uuid-ev', eventCode: '36385842', homeTeam: { name: 'South Africa' }, awayTeam: { name: 'Bangladesh' }, league: 'ODI', venue: '', startTime: '', status: 'upcoming', markets: [market] };

test('a bookmaker market shows its live prices and sends a bookmaker leg', () => {
  const clicks = [];
  const { container } = render(h(MarketCard, {
    market, event, isExpanded: true, betSlip: null, myBets: [], onToggle: () => {},
    liveMap: { 43922572: live },
    onOddsClick: (...args) => clicks.push(args),
  }));
  const buttons = [...container.querySelectorAll('button.nova-ev-odd')];
  assert.equal(buttons.length, 2, 'South Africa back and lay are open');
  // Shown as bookmaker rates, (price − 1) × 100 (owner 2026-12-16); the click below still sends 1.18
  assert.equal(buttons[0].textContent, '18');
  assert.equal(buttons[1].textContent, '20');
  assert.equal(container.querySelectorAll('.nova-ev-odd[data-locked="true"]').length, 2, 'the suspended runner is locked');

  fireEvent.click(buttons[0]);
  assert.equal(clicks.length, 1);
  const [team, odds, side, , , , extras] = clicks[0];
  assert.equal(team, 'South Africa');
  assert.equal(odds, 1.18);
  assert.equal(side, 'back');
  assert.equal(extras.marketType, 'bookmaker');
  assert.equal(extras.marketCode, '43922572');
  assert.equal(String(extras.selectionId), '47502600');
});

test('before the socket answers, every bookmaker box is locked', () => {
  const { container } = render(h(MarketCard, {
    market, event, isExpanded: true, betSlip: null, myBets: [], onToggle: () => {}, liveMap: {}, onOddsClick: () => {},
  }));
  assert.equal(container.querySelectorAll('button.nova-ev-odd').length, 0);
  assert.equal(container.querySelectorAll('.nova-ev-odd[data-locked="true"]').length, 4);
});
