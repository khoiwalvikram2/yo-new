// Bookmaker prices read as rates, as on the gw sites (owner 2026-12-16): (decimal − 1) × 100, so 2.92 shows "192"
// and 1.48 shows "48", one Back and one Lay box per runner with no size under it. The slip, the event page's bets
// and My Bets show the same rate. Display only: bets are still sent and stored at the decimal price.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'Node', 'Event', 'KeyboardEvent', 'localStorage']) {
  Object.defineProperty(globalThis, key, { configurable: true, value: key === 'window' ? dom.window : dom.window[key] });
}
const React = require('react');
const { render, cleanup, fireEvent, within } = require('@testing-library/react');
const { loader, root } = require('./load-source.cjs');
const h = React.createElement;
const spy = (implementation = () => undefined) => { const fn = (...args) => { fn.calls.push(args); return implementation(...args); }; fn.calls = []; return fn; };
test.afterEach(() => { cleanup(); localStorage.clear(); });

const globals = { window, document, navigator, localStorage, HTMLInputElement, Node, setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame: callback => setTimeout(callback, 0), cancelAnimationFrame: clearTimeout };

test('the rate is (price − 1) × 100, with only the decimals it needs', () => {
  const { formatBookmakerRate, formatOdds, isFixedOddsMarket } = loader({}, globals)('src/lib/oddsText.ts');
  assert.equal(formatBookmakerRate(2.92), '192');
  assert.equal(formatBookmakerRate(3.08), '208');
  assert.equal(formatBookmakerRate(1.48), '48');
  assert.equal(formatBookmakerRate(1.335), '33.5');
  assert.equal(formatBookmakerRate(1.3), '30');
  assert.equal(formatBookmakerRate(1.125), '12.5');
  assert.equal(formatBookmakerRate(1), '-');
  assert.equal(formatBookmakerRate(Number.NaN), '-');
  assert.equal(formatOdds(2.92, 'bookmaker'), '192');
  assert.equal(formatOdds(2.92, 'BOOKMAKER'), '192');
  assert.equal(formatOdds(2.9, 'exchange'), '2.90');
  assert.equal(formatOdds(2.9, undefined), '2.90');
  assert.equal(formatOdds(161, 'fancy'), '161');
  assert.equal(isFixedOddsMarket('bookmaker'), true);
  assert.equal(isFixedOddsMarket('fancy'), true);
  assert.equal(isFixedOddsMarket('exchange'), false);
});

// ---------------------------------------------------------------- the market on the event page
const layouts = loader({
  [path.join(root, 'src/components/sport-event/FancyBookDisplay.tsx')]: { __esModule: true, default: () => null },
}, globals);
const StandardMarketLayout = layouts('src/components/sport-event/StandardMarketLayout.tsx').default;

const bookmaker = {
  id: 'uuid-bm', name: 'Bookmaker', type: 'bookmaker', marketType: 'bookmaker', status: 'active', marketCode: '43922572',
  odds: [
    { selection: 'South Africa W', selectionId: '1', back: 2.92, lay: 3.08, volume: 5000 },
    { selection: 'India W', selectionId: '2', back: 1.48, lay: 1.52, volume: 700 },
  ],
};
const prices = container => [...container.querySelectorAll('.nova-ev-odd')].map(box => box.textContent);

test('a bookmaker runner shows one Back and one Lay rate, no size under it; a click still sends the decimal price', () => {
  const clicks = [];
  const { container } = render(h(StandardMarketLayout, { market: bookmaker, onOddsClick: (...args) => clicks.push(args) }));
  assert.deepEqual(prices(container), ['192', '208', '48', '52']);
  assert.equal(container.querySelectorAll('.nova-ev-odd-size').length, 0, 'no size or volume under a bookmaker rate');
  fireEvent.click(container.querySelectorAll('button.nova-ev-odd')[0]);
  assert.equal(clicks[0][1], 2.92);
  assert.equal(clicks[0][2], 'back');
});

test('other markets keep decimal prices and their size', () => {
  const exchange = { ...bookmaker, id: 'uuid-x', name: 'Winner', type: 'match-odds', marketType: 'exchange' };
  const { container } = render(h(StandardMarketLayout, { market: exchange }));
  assert.deepEqual(prices(container), ['2.925K', '3.085K', '1.48700', '1.52700']);
});

// ---------------------------------------------------------------- the bet slip
function slipHarness(variant, betOverrides = {}) {
  const placeSportsBet = spy(() => new Promise(() => {}));
  const bet = {
    team: 'South Africa W', market: 'Bookmaker', type: 'back', odds: 2.92, teamIndex: 0, marketType: 'bookmaker',
    marketId: 'uuid-bm', selectionId: '1', marketCode: '43922572', inline: variant === 'inline', ...betOverrides,
  };
  const event = { id: 'event-id', eventId: 'event-id', sportId: 'sport-id', leagueId: 'league-id', homeTeam: { name: 'A' }, awayTeam: { name: 'B' }, markets: [] };
  const provider = { closeQuickBet: spy(), updateQuickBet: spy(), openQuickBet: spy(), quickBet: bet, isOpen: true };
  const auth = { isAuthenticated: true, user: { balance: 1000, exposure: 0, playerType: 'REGULAR' }, openAuthModal: spy(), refreshUser: spy() };
  const sports = { settings: { exchange: { minStake: 100, maxStake: 50000 }, bookmaker: { minStake: 100, maxStake: 50000 }, fancy: { minStake: 100, maxStake: 50000 } } };
  const load = loader({
    [path.join(root, 'src/components/sports/BetSlipProvider.tsx')]: { useBetSlip: () => provider },
    '@/lib/auth': { useAuth: () => auth },
    '@/lib/api/user': { placeSportsBet, placeFancyBet: spy() }, '@/lib/notify': { notify: { error: spy(), success: spy() } },
    '@/hooks/useAppSettings': { useRiskConfig: () => ({ cashoutEnabled: true, overallExposureCap: null }) },
    '@/hooks/useStakeLimits': { useStakeLimits: () => ({ canPlaceStake: () => ({ allowed: true }) }) },
    '@/hooks/useSportsSettings': { useSportsSettings: () => sports },
    '@/lib/hooks/useOddsSocket': { useOddsSocket: () => undefined },
    [path.join(root, 'src/components/sport-event/fancySocketOdds.ts')]: { getFancyLiveSnapshot: () => null },
  }, globals);
  const EnterpriseBetSlip = load('src/components/sport-event/EnterpriseBetSlip.tsx').default;
  const view = render(h(EnterpriseBetSlip, { bet, event, variant }));
  return { view, placeSportsBet };
}

test('the phone row slip shows the bookmaker rate, fixed, and places the decimal price', () => {
  const { view, placeSportsBet } = slipHarness('inline');
  const ui = within(view.getByRole('group', { name: 'Bet slip: South Africa W' }));
  const odds = ui.getByRole('spinbutton', { name: 'Your odds' });
  assert.equal(odds.value, '192');
  assert.equal(odds.readOnly, true, 'a bookmaker rate comes from the feed: not editable');
  assert.equal(Boolean(ui.queryByRole('button', { name: 'Lower odds' })), false);
  assert.equal(Boolean(ui.queryByRole('button', { name: 'Raise odds' })), false);
  fireEvent.click(ui.getByRole('button', { name: '500' }));
  fireEvent.click(ui.getByRole('button', { name: 'Place bet' }));
  assert.equal(placeSportsBet.calls.length, 1);
  assert.equal(placeSportsBet.calls[0][0].odds, 2.92);
  assert.equal(placeSportsBet.calls[0][0].marketType, 'bookmaker');
});

test('the desktop slip shows the bookmaker rate, fixed', () => {
  const load = loader({
    [path.join(root, 'src/components/sports/BetSlipProvider.tsx')]: { useBetSlip: () => ({ quickBet: desktopBet, isOpen: true, closeQuickBet: () => {}, updateQuickBet: () => {}, openQuickBet: () => {} }) },
    '@/lib/auth': { useAuth: () => ({ isAuthenticated: true, user: { balance: 1000, exposure: 0 }, openAuthModal: () => {}, refreshUser: () => {} }) },
    '@/lib/api/user': { placeSportsBet: () => new Promise(() => {}), placeFancyBet: () => new Promise(() => {}) },
    '@/lib/notify': { notify: { error: () => {}, success: () => {} } },
    '@/hooks/useAppSettings': { useRiskConfig: () => ({ cashoutEnabled: true, overallExposureCap: null }) },
    '@/hooks/useStakeLimits': { useStakeLimits: () => ({ canPlaceStake: () => ({ allowed: true }) }) },
    '@/hooks/useSportsSettings': { useSportsSettings: () => ({ settings: { bookmaker: { minStake: 100, maxStake: 50000 } } }) },
    '@/lib/hooks/useOddsSocket': { useOddsSocket: () => undefined },
    [path.join(root, 'src/components/sport-event/fancySocketOdds.ts')]: { getFancyLiveSnapshot: () => null },
  }, globals);
  const DesktopBetSlipSidebar = load('src/components/sport-event/DesktopBetSlipSidebar.tsx').default;
  const event = { id: 'event-id', eventId: 'event-id', sportId: 'sport-id', leagueId: 'league-id', homeTeam: { name: 'A' }, awayTeam: { name: 'B' }, markets: [] };
  const { container } = render(h(DesktopBetSlipSidebar, { event }));
  const odds = container.querySelector('#nova-slip-odds');
  assert.equal(Boolean(odds), true, 'the desktop slip renders its odds field');
  assert.equal(odds.value, '48');
  assert.equal(odds.readOnly, true);
  assert.equal(container.querySelectorAll('[aria-label="Lower odds"], [aria-label="Raise odds"]').length, 0);
});
const desktopBet = { team: 'India W', market: 'Bookmaker', type: 'back', odds: 1.48, teamIndex: 1, marketType: 'bookmaker', marketId: 'uuid-bm', selectionId: '2', marketCode: '43922572' };

// ---------------------------------------------------------------- bets already placed
test('the event page bets list shows a bookmaker bet at its rate', () => {
  const BetHistoryTimeline = loader({}, globals)('src/components/sport-event/BetHistoryTimeline.tsx').default;
  const bets = [
    { id: 'b1', marketId: 'uuid-bm', market: 'Bookmaker', marketType: 'bookmaker', selection: 'India W', type: 'back', odds: 1.48, stake: 1000, status: 'pending' },
    { id: 'b2', marketId: 'uuid-mo', market: 'Match Odds', marketType: 'exchange', selection: 'India W', type: 'back', odds: 1.48, stake: 1000, status: 'pending' },
  ];
  const { container } = render(h(BetHistoryTimeline, { bets }));
  // The first number cell of each row is its odds.
  const odds = [...container.querySelectorAll('tr')].map(row => row.querySelector('td.is-num')?.textContent).filter(Boolean);
  assert.deepEqual(odds, ['48', '1.48'], 'bookmaker at its rate, Match Odds as decimal odds');
});
