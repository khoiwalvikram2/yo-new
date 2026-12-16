// Phones (owner 2026-12-16): a picked price opens the bet slip right under its row, laid out as the owner's
// reference: limits and free balance, the price and the stake, eight stake buttons, Min / Max / Edit stake / Clear,
// then Cancel and Place bet. The layouts place it (RowSlipContext); EnterpriseBetSlip's "inline" variant draws it.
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

// ---------------------------------------------------------------- where the layouts put the slip
const layouts = loader({
  [path.join(root, 'src/components/sport-event/FancyBookDisplay.tsx')]: { __esModule: true, default: () => null },
  'react-i18next': { useTranslation: () => ({ t: (key, opts = {}) => opts.defaultValue ?? key }) },
}, globals);
const { RowSlipContext, isInlineSlip, isRowSlip } = layouts('src/components/sport-event/rowSlip.ts');
const StandardMarketLayout = layouts('src/components/sport-event/StandardMarketLayout.tsx').default;
const MatchOddsLayout = layouts('src/components/sport-event/MatchOddsLayout.tsx').default;

// The event page provides RowBetSlip; a marker stands in for it here.
const Marker = ({ marketName, selection }) => h('div', { 'data-row-slip': `${marketName}/${selection}` });
const withSlip = element => h(RowSlipContext.Provider, { value: Marker }, element);
const markers = container => [...container.querySelectorAll('[data-row-slip]')].map(node => node.getAttribute('data-row-slip'));

const session = {
  id: 'fancy-1', name: 'Session Markets', type: 'fancy', marketType: 'fancy', status: 'active', marketCode: 'F1',
  odds: [
    { selection: '30 Over Runs KAR', selectionId: 's30', back: 161, lay: 160, fancyData: { bs1: 100, ls1: 100, status1: 'ACTIVE' } },
    { selection: '28 Over Runs KAR', selectionId: 's28', back: 148, lay: 147, fancyData: { bs1: 100, ls1: 100, status1: 'ACTIVE' } },
  ],
};
const slip = (extra = {}) => ({ team: '28 Over Runs KAR', odds: 147, type: 'lay', market: 'Session Markets', teamIndex: 1, inline: true, openId: 1, buttonId: 'Session Markets-1-lay-147', marketType: 'fancy', ...extra });

test('the slip a price click opened sits right under that row, and only there', () => {
  const { container } = render(withSlip(h(StandardMarketLayout, { market: session, betSlip: slip(), event: {}, onOddsClick: () => {} })));
  assert.deepEqual(markers(container), ['Session Markets/28 Over Runs KAR']);
  const rows = [...container.querySelectorAll('[data-market-row]')];
  assert.equal(rows[1].nextElementSibling?.getAttribute('data-row-slip'), 'Session Markets/28 Over Runs KAR', 'directly below the 28 Over row');
  assert.equal(rows[0].nextElementSibling === rows[1], true, 'nothing between the first two rows');
});

test('no row slip for a cashout slip, a slip on another market, or a layout the event page does not wrap', () => {
  for (const betSlip of [slip({ isCashout: true }), slip({ inline: false }), slip({ market: 'Other' }), null]) {
    const { container } = render(withSlip(h(StandardMarketLayout, { market: session, betSlip, event: {}, onOddsClick: () => {} })));
    assert.deepEqual(markers(container), [], JSON.stringify(betSlip));
    cleanup();
  }
  const { container } = render(h(StandardMarketLayout, { market: session, betSlip: slip(), event: {}, onOddsClick: () => {} }));
  assert.deepEqual(markers(container), [], 'no provider, no slip');
});

test('a suspended market keeps the open slip under its notice', () => {
  const { container } = render(withSlip(h(StandardMarketLayout, { market: { ...session, status: 'suspended' }, betSlip: slip(), event: {}, onOddsClick: () => {} })));
  assert.equal(Boolean(container.querySelector('.nova-ev-market-suspended')), true);
  assert.deepEqual(markers(container), ['Session Markets/28 Over Runs KAR']);
});

test('Match Odds puts the slip inside the picked runner, under its prices', () => {
  const ladder = (back, lay) => ({ availableToBack: [{ price: back - 0.02, size: 10 }, { price: back - 0.01, size: 10 }, { price: back, size: 10 }], availableToLay: [{ price: lay, size: 10 }, { price: lay + 0.01, size: 10 }, { price: lay + 0.02, size: 10 }] });
  const market = { id: 'mo', name: 'Match Odds', type: 'match-odds', marketType: 'exchange', status: 'active', odds: [
    { selection: 'Karnataka', selectionId: 1, back: 1.8, lay: 1.82, ex: ladder(1.8, 1.82) },
    { selection: 'Mumbai', selectionId: 2, back: 2.2, lay: 2.24, ex: ladder(2.2, 2.24) },
  ] };
  const betSlip = { team: 'Mumbai', odds: 2.2, type: 'back', market: 'Match Odds', teamIndex: 1, inline: true, openId: 2 };
  const { container } = render(withSlip(h(MatchOddsLayout, { market, event: {}, betSlip, myBets: [], onOddsClick: () => {} })));
  const runners = [...container.querySelectorAll('.nova-ev-runner')];
  assert.equal(runners[0].querySelector('[data-row-slip]') === null, true, 'not under Karnataka');
  const marker = runners[1].querySelector('[data-row-slip]');
  assert.equal(marker?.getAttribute('data-row-slip'), 'Match Odds/Mumbai');
  assert.equal(marker.previousElementSibling?.hasAttribute('data-market-row'), true, 'right after the row of prices');
});

test('the bottom sheet is left to slips that are not inline (the cashout slip)', () => {
  assert.equal(isInlineSlip(slip()), true);
  assert.equal(isInlineSlip(slip({ isCashout: true })), false);
  assert.equal(isInlineSlip({ ...slip(), inline: undefined }), false);
  assert.equal(isRowSlip(slip(), 'Session Markets', '28 Over Runs KAR'), true);
  assert.equal(isRowSlip(slip(), 'Session Markets', '30 Over Runs KAR'), false);
});

// ---------------------------------------------------------------- the slip itself
function slipHarness(betOverrides = {}, user = { balance: 1000, exposure: 200, playerType: 'REGULAR' }) {
  const placeSportsBet = spy(() => new Promise(() => {}));
  const placeFancyBet = spy(() => new Promise(() => {}));
  const closeQuickBet = spy();
  const notify = { error: spy(), success: spy() };
  const bet = { team: 'Mumbai', market: 'Match Odds', type: 'back', odds: 2.2, teamIndex: 1, marketType: 'exchange', marketId: 'market-id', selectionId: 2, marketCode: 'market-code', inline: true, ...betOverrides };
  const event = { id: 'event-id', eventId: 'event-id', sportId: 'sport-id', leagueId: 'league-id', homeTeam: { name: 'A' }, awayTeam: { name: 'B' }, markets: [] };
  // Stable hook results, as the real providers give: the slip's effects depend on them.
  const provider = { closeQuickBet, updateQuickBet: spy(), openQuickBet: spy() };
  const auth = { isAuthenticated: true, user, openAuthModal: spy(), refreshUser: spy() };
  const sports = { settings: { exchange: { minStake: 100, maxStake: 50000 }, fancy: { minStake: 100, maxStake: 50000 } } };
  const risk = { cashoutEnabled: true, overallExposureCap: null };
  const limits = { canPlaceStake: () => ({ allowed: true }) };
  const load = loader({
    [path.join(root, 'src/components/sports/BetSlipProvider.tsx')]: { useBetSlip: () => provider },
    '@/lib/auth': { useAuth: () => auth },
    '@/lib/api/user': { placeSportsBet, placeFancyBet }, '@/lib/notify': { notify },
    '@/hooks/useAppSettings': { useRiskConfig: () => risk },
    '@/hooks/useStakeLimits': { useStakeLimits: () => limits },
    '@/hooks/useSportsSettings': { useSportsSettings: () => sports },
    '@/lib/hooks/useOddsSocket': { useOddsSocket: () => undefined },
    [path.join(root, 'src/components/sport-event/fancySocketOdds.ts')]: { getFancyLiveSnapshot: () => null },
  }, globals);
  const EnterpriseBetSlip = load('src/components/sport-event/EnterpriseBetSlip.tsx').default;
  const view = render(h(EnterpriseBetSlip, { bet, event, variant: 'inline' }));
  const panel = view.getByRole('group', { name: `Bet slip: ${bet.team}` });
  return { view, panel, ui: within(panel), placeSportsBet, placeFancyBet, closeQuickBet, notify };
}
const stakeOf = ui => ui.getByRole('textbox', { name: 'Stake' }).value;

test('the row slip shows the limits and the free balance, and draws no sheet', () => {
  const { view, panel, ui } = slipHarness();
  assert.equal(panel.getAttribute('data-enterprise-betslip'), 'inline');
  assert.equal(panel.classList.contains('is-back'), true, 'tinted by its side');
  assert.equal(view.queryByRole('dialog') === null, true, 'not a dialog or bottom sheet');
  assert.equal(panel.querySelector('.nova-ev-row-slip-meta').textContent, 'Min 100 · Max 50KAvl. bal ₹800.00');
  assert.equal(ui.getByRole('spinbutton', { name: 'Your odds' }).value, '2.20');
  assert.equal(stakeOf(ui), '');
  assert.deepEqual(ui.getAllByRole('button').map(button => button.getAttribute('aria-label') ?? button.textContent), [
    'Lower odds', 'Raise odds',
    '100', '500', '1,000', '2,000', '5,000', '10,000', '25,000', '50,000',
    'Min', 'Max', 'Edit stake', 'Clear', 'Cancel', 'Place bet',
  ]);
  assert.equal(ui.getByRole('button', { name: 'Place bet' }).disabled, true, 'no stake, no bet');
});

test('stake buttons set the stake; Min, Max and Clear work on it; Cancel closes the slip', () => {
  const { ui, closeQuickBet } = slipHarness();
  fireEvent.click(ui.getByRole('button', { name: '5,000' }));
  assert.equal(stakeOf(ui), '5000');
  fireEvent.click(ui.getByRole('button', { name: '1,000' }));
  assert.equal(stakeOf(ui), '1000', 'a button sets the stake, it does not add to it');
  fireEvent.click(ui.getByRole('button', { name: 'Min' }));
  assert.equal(stakeOf(ui), '100');
  fireEvent.click(ui.getByRole('button', { name: 'Max' }));
  assert.equal(stakeOf(ui), '800', 'max = the free balance (1000 - 200) under the market max');
  assert.match(ui.getByText(/^Profit/).textContent, /Profit ₹960\.00/);
  fireEvent.click(ui.getByRole('button', { name: 'Clear' }));
  assert.equal(stakeOf(ui), '');
  fireEvent.click(ui.getByRole('button', { name: 'Cancel' }));
  assert.equal(closeQuickBet.calls.length, 1);
});

test('Edit stake changes the eight amounts, keeps them on the device, and Enter there places nothing', () => {
  const { ui, placeSportsBet, notify } = slipHarness();
  fireEvent.change(ui.getByRole('textbox', { name: 'Stake' }), { target: { value: '300' } });
  fireEvent.click(ui.getByRole('button', { name: 'Edit stake' }));
  const first = ui.getByRole('textbox', { name: 'Stake button 1' });
  assert.equal(first.value, '100');
  fireEvent.change(first, { target: { value: '15a0' } });
  assert.equal(first.value, '150', 'digits only');
  fireEvent.keyDown(first, { key: 'Enter' });
  assert.equal(placeSportsBet.calls.length, 0, 'Enter in the editor is not Place bet');
  fireEvent.change(ui.getByRole('textbox', { name: 'Stake button 2' }), { target: { value: '' } });
  fireEvent.click(ui.getByRole('button', { name: 'Save stakes' }));
  assert.equal(notify.error.calls.at(-1)?.[0], 'Enter an amount on every stake button');
  fireEvent.change(ui.getByRole('textbox', { name: 'Stake button 2' }), { target: { value: '750' } });
  fireEvent.click(ui.getByRole('button', { name: 'Save stakes' }));
  assert.equal(Boolean(ui.queryByRole('button', { name: '150' })), true);
  assert.equal(Boolean(ui.queryByRole('button', { name: '750' })), true);
  assert.equal(localStorage.getItem('stakex_stake_chips'), JSON.stringify([150, 750, 1000, 2000, 5000, 10000, 25000, 50000]));
  cleanup();
  const again = slipHarness();
  assert.equal(Boolean(again.ui.queryByRole('button', { name: '150' })), true, 'the next slip uses the saved amounts');
});

test('Place bet sends the same exchange payload as the other slips', () => {
  const { ui, placeSportsBet } = slipHarness();
  fireEvent.click(ui.getByRole('button', { name: '500' }));
  fireEvent.click(ui.getByRole('button', { name: 'Place bet' }));
  assert.equal(placeSportsBet.calls.length, 1);
  assert.equal(JSON.stringify(placeSportsBet.calls[0][0]), JSON.stringify({ eventId: 'event-id', sportId: 'sport-id', leagueId: 'league-id', marketId: 'market-id', marketCode: 'market-code', marketType: 'exchange', selectionId: 2, selection: 'Mumbai', selectionType: 'back', odds: 2.2, stake: 500 }));
});

test('a fancy line shows its fixed price with the size and no odds steps', () => {
  const { ui, panel } = slipHarness({ team: '28 Over Runs KAR', market: 'Session Markets', type: 'lay', odds: 147, marketType: 'fancy', oddsSize: 100, selectionId: 's28' });
  assert.equal(panel.classList.contains('is-lay'), true);
  const odds = ui.getByRole('spinbutton', { name: 'Your odds' });
  assert.equal(odds.value, '147'); assert.equal(odds.readOnly, true);
  assert.equal(panel.querySelector('.nova-ev-row-slip-odds small').textContent, '/100');
  assert.equal(ui.queryByRole('button', { name: 'Lower odds' }) === null, true);
});

test('a fresh price click starts with an empty stake; a slip drawn again keeps the stake it carried', () => {
  assert.equal(stakeOf(slipHarness({ openId: 7 }).ui), '');
  cleanup();
  assert.equal(stakeOf(slipHarness({ openId: 7, stake: 300 }).ui), '300');
});
