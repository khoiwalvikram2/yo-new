// The live scorecard on the event page (owner 2026-12-17, asiasport247): the server proxies the provider's JSON
// (sportsScorecard, the provider answers only whitelisted server IPs) and user01 draws it in its own look, not gw's.
// Owner 2026-12-18 picked canvas design C ("Turf ring"), each sport on its own ground: cricket on a stadium with the
// chase ring, this over on a pitch strip, chips and Batting / Bowling / Info tabs; football on a pitch with the score in
// the centre circle and a match clock; tennis on a court with the sets, a point tile and the game's moment.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'Event', 'localStorage']) {
  Object.defineProperty(globalThis, key, { configurable: true, value: key === 'window' ? dom.window : dom.window[key] });
}
const React = require('react');
const { render, cleanup, waitFor, fireEvent } = require('@testing-library/react');
const { loader } = require('./load-source.cjs');
const h = React.createElement;
test.afterEach(() => cleanup());

const globals = { window, document, navigator, localStorage, Node, setTimeout, clearTimeout };

// The provider's reply for a live T20 chase (captured 2026-10-13, as in gw's parser tests).
const t20 = {
  success: true,
  sport: 'cricket',
  data: {
    match: { team1: 'PAK', team2: 'SL', commentary: 'FOUR', targetText: 'SL need 62 runs off 50 balls', partnership: '33 (22)', lastWicket: 'Sineth Jayawardena 38 (26)' },
    innings: [
      { team: 'PAK', innings: 1, score: '168/8', overs: '(20.0)' },
      { team: 'SL', innings: 1, score: '107/2', overs: '(11.4)' },
    ],
    rates: { crr: '8.4', rrr: '7.44' },
    overs: [
      { over: 'Over 12', balls: ['4', '1', '0', 'W'] },
      { over: 'Over 11', balls: ['4', '1', '1', '1', '1', '2'] },
    ],
    batsmen: [
      { name: '*Kusal Mendis', runs: '49', balls: '32', fours: '6', sixes: '1', strikeRate: '153.13' },
      { name: 'Kamindu Mendis', runs: '14', balls: '10', fours: '1', sixes: '0', strikeRate: '140' },
    ],
    bowlers: [{ name: 'Salman Mirza', overs: '1.4', runs: '21', maidens: '0', wickets: '1', economy: '12.6' }],
  },
};
const tennis = {
  success: true,
  sport: 'tennis',
  setInfo: { currentSet: 'Set 2', setLabels: ['1', '2'], pointLabel: 'POINT', player1Points: '30', player2Points: '40' },
  players: [
    { name: 'Casper Ruud', serving: false, sets: ['6', '2'] },
    { name: 'Felix Auger-Aliassime', serving: true, sets: ['4', '3'] },
  ],
};
const football = { success: true, sport: 'football', data: { match: { team1: 'Yokohama FC', team2: 'Urawa', score: '2-1', time: "63'", halfTime: '1-0' } } };

function mount(reply) {
  const calls = [];
  const LiveScoreCard = loader({
    '@/lib/api/scorecard': { getSportsScorecard: async code => { calls.push(code); return reply; } },
  }, globals)('src/components/sport-event/LiveScoreCard.tsx').default;
  const view = render(h(LiveScoreCard, { eventCode: '35826600' }));
  return { ...view, calls };
}
const texts = (root, selector) => [...root.querySelectorAll(selector)].map(node => node.textContent.trim());

const firstInnings = {
  success: true,
  sport: 'cricket',
  data: {
    match: { team1: 'PAK', team2: 'SL', commentary: 'SIX', targetText: '', partnership: '41 (27)', lastWicket: '' },
    innings: [
      { team: 'PAK', innings: 1, score: '98/2', overs: '(11.0)' },
      { team: 'SL', innings: 1, score: '0/0', overs: '(0.0)' },
    ],
    rates: { crr: '8.91', rrr: '' },
    overs: [],
    batsmen: [],
    bowlers: [],
  },
};
const breakPoint = {
  success: true,
  sport: 'tennis',
  setInfo: { currentSet: 'Set 3', setLabels: ['1', '2', '3'], pointLabel: 'POINT', player1Points: '30', player2Points: '40' },
  players: [
    { name: 'Rafael Varga', serving: true, sets: ['6', '3', '5'] },
    { name: 'Tom Moreau', serving: false, sets: ['4', '6', '4'] },
  ],
};
const attr = (root, selector, name) => [...root.querySelectorAll(selector)].map(node => node.getAttribute(name));

test('cricket: the batting side first with code, score and overs; the chase on the ring; the meta line', async () => {
  const { container, calls } = mount(t20);
  await waitFor(() => assert.ok(container.querySelector('[data-sport="cricket"]'), 'score drawn'));
  assert.deepEqual(calls, ['35826600'], 'asked the server for this event code');
  assert.deepEqual(texts(container, '.ls-side-code'), ['SL', 'PAK']);
  assert.deepEqual(texts(container, '.ls-side-score'), ['107-2', '168-8']);
  assert.deepEqual(texts(container, '.ls-side-overs'), ['11.4 ov', '20 ov']);
  assert.deepEqual(attr(container, '.ls-side', 'data-batting'), ['true', 'false']);
  assert.match(container.querySelector('.ls-meta').textContent, /Target 169/);
  const ring = container.querySelector('.ls-ring');
  assert.equal(ring.getAttribute('aria-label'), 'Chase: 107 of 169 runs, 62 needed from 50 balls');
  assert.deepEqual(texts(ring, 'text'), ['62', 'OFF 50']);
  assert.deepEqual(texts(container, '.ls-chip'), ['Wkts left8', 'CRR8.4', 'RRR7.44']);
  assert.deepEqual(attr(container, '.ls-chip', 'data-accent'), ['false', 'false', 'true']);
});

test('cricket: this over on the pitch strip, the balls still to come as empty slots', async () => {
  const { container } = mount(t20);
  await waitFor(() => assert.ok(container.querySelector('.ls-pitch'), 'strip drawn'));
  assert.equal(container.querySelector('.ls-pitch-label').textContent.trim(), 'Ov 12');
  const balls = [...container.querySelectorAll('.ls-ball')];
  assert.deepEqual(balls.map(ball => ball.textContent.trim()), ['4', '1', '•', 'W', '', '']);
  assert.deepEqual(balls.map(ball => ball.getAttribute('data-kind')), ['four', 'run', 'dot', 'wicket', 'next', 'next']);
  assert.equal(container.querySelector('.ls-balls').getAttribute('aria-label'), 'Ov 12: 4, 1, 0, W');
});

test('cricket: Batting, Bowling and Info tabs switch the panel', async () => {
  const { container, getByRole } = mount(t20);
  await waitFor(() => assert.ok(container.querySelector('.ls-tab'), 'tabs drawn'));
  assert.deepEqual(texts(container, '.ls-tab'), ['Batting', 'Bowling', 'Info']);
  assert.deepEqual(attr(container, '.ls-tab', 'aria-selected'), ['true', 'false', 'false']);
  assert.deepEqual(texts(container, '.ls-p-name'), ['Kusal Mendis', 'Kamindu Mendis']);
  assert.deepEqual(texts(container, '.ls-p-tag'), ['On strike', '']);
  assert.deepEqual(texts(container, '.ls-p-main'), ['49 (32)', '14 (10)']);
  assert.deepEqual(texts(container, '.ls-p-sub'), ['4s 6 · 6s 1 · SR 153.13', '4s 1 · 6s 0 · SR 140']);

  fireEvent.click(getByRole('tab', { name: 'Bowling' }));
  assert.deepEqual(attr(container, '.ls-tab', 'aria-selected'), ['false', 'true', 'false']);
  assert.deepEqual(texts(container, '.ls-p-name'), ['Salman Mirza']);
  assert.deepEqual(texts(container, '.ls-p-tag'), ['Bowling']);
  assert.deepEqual(texts(container, '.ls-p-main'), ['1-21 (1.4 ov)']);
  assert.deepEqual(texts(container, '.ls-p-sub'), ['Maidens 0 · Econ 12.6']);

  fireEvent.click(getByRole('tab', { name: 'Info' }));
  assert.deepEqual(texts(container, '.ls-info'), [
    'Partnership33 (22)', 'Last wicketSineth Jayawardena 38 (26)', 'Last ballFOUR', 'Previous overOv 11 · 10 runs',
  ]);
  assert.equal(container.querySelector('[role="tabpanel"]').getAttribute('aria-labelledby'), getByRole('tab', { name: 'Info' }).id);
});

test('cricket, first innings: run rate on the ring, the other side yet to bat, only the tabs with something in them', async () => {
  const { container } = mount(firstInnings);
  await waitFor(() => assert.ok(container.querySelector('[data-sport="cricket"]'), 'score drawn'));
  assert.deepEqual(texts(container, '.ls-side-code'), ['PAK', 'SL']);
  assert.deepEqual(texts(container, '.ls-side-score'), ['98-2']);
  assert.equal(container.querySelectorAll('.ls-side')[1].querySelector('.ls-side-wait').textContent.trim(), 'Yet to bat');
  assert.equal(/Target/.test(container.querySelector('.ls-meta').textContent), false, 'no target before the chase');
  assert.equal(container.querySelector('.ls-ring').getAttribute('aria-label'), 'Run rate 8.91');
  assert.deepEqual(texts(container.querySelector('.ls-ring'), 'text'), ['8.91', 'RUN RATE']);
  assert.deepEqual(texts(container, '.ls-chip'), ['Wkts left8', 'CRR8.91', "P'ship41 (27)"]);
  assert.equal(Boolean(container.querySelector('.ls-pitch')), false, 'no over in the reply, no strip');
  assert.deepEqual(texts(container, '.ls-tab'), ['Info']);
  assert.deepEqual(texts(container, '.ls-info'), ['Partnership41 (27)', 'Last ballSIX']);
});

test('tennis: the court card with the server marked, games per set, the point tile and the moment', async () => {
  const { container } = mount(tennis);
  await waitFor(() => assert.ok(container.querySelector('[data-sport="tennis"]'), 'score drawn'));
  assert.deepEqual(texts(container, '.ls-t-name'), ['Casper Ruud', 'Felix Auger-Aliassime']);
  assert.deepEqual(attr(container, '.ls-t-row', 'data-serving'), ['false', 'true']);
  assert.deepEqual(texts(container, '.ls-t-head .ls-t-set'), ['1', '2']);
  assert.deepEqual(texts(container.querySelectorAll('.ls-t-row')[0], '.ls-t-set'), ['6', '2']);
  assert.deepEqual(attr(container, '.ls-t-row .ls-t-set', 'data-state'), ['won', 'live', 'lost', 'live']);
  assert.match(container.querySelector('.ls-meta').textContent, /Set 2/);
  assert.match(container.querySelector('.ls-t-sets').textContent, /Sets\s*1-0/);
  const tile = container.querySelector('.ls-t-point');
  assert.equal(tile.getAttribute('aria-label'), 'Points in this game: Casper Ruud 30, Felix Auger-Aliassime 40');
  assert.deepEqual(texts(tile, '.ls-t-pts'), ['30', '40']);
  assert.equal(tile.querySelector('.ls-t-codes').textContent.trim(), 'RUU · AUG');
  assert.equal(container.querySelector('.ls-t-moment-label').textContent.trim(), 'Game point');
  assert.equal(container.querySelector('.ls-t-moment-note').textContent.trim(), 'Auger-Aliassime serving');
});

test('tennis: a break point while the server serves for the set', async () => {
  const { container } = mount(breakPoint);
  await waitFor(() => assert.ok(container.querySelector('[data-sport="tennis"]'), 'score drawn'));
  assert.match(container.querySelector('.ls-t-sets').textContent, /Sets\s*1-1/);
  assert.equal(container.querySelector('.ls-t-moment-label').textContent.trim(), 'Break point');
  assert.equal(container.querySelector('.ls-t-moment-note').textContent.trim(), 'Varga serving for the set at 5-4');
});

test('football: the pitch card with codes, goals, the clock, the half and the half-time score', async () => {
  const { container } = mount(football);
  await waitFor(() => assert.ok(container.querySelector('[data-sport="football"]'), 'score drawn'));
  assert.deepEqual(texts(container, '.ls-f-name'), ['Yokohama FC', 'Urawa']);
  assert.deepEqual(texts(container, '.ls-f-crest'), ['YOK', 'URA']);
  assert.deepEqual(texts(container, '.ls-f-goals'), ['2', '1']);
  assert.equal(container.querySelector('.ls-f-clock').textContent.trim(), "63'");
  assert.match(container.querySelector('.ls-meta').textContent, /2nd half/);
  assert.match(container.querySelector('.ls-f-ht').textContent, /HT\s*1-0/);
  const bar = container.querySelector('.ls-f-time');
  assert.equal(bar.getAttribute('aria-label'), 'Match clock 63 of 90 minutes');
  assert.match(bar.textContent, /27 min to go/);
  assert.equal(Boolean(container.querySelector('.ls-f-goal')), false, 'no goal seen yet');
});

test('football: a goal seen while watching marks the side that scored', async () => {
  const replies = [{ ...football, data: { match: { ...football.data.match, score: '1-1' } } }, football];
  // Polls come at once (the goal mark keeps its own long timer), and the page counts as visible: jsdom says hidden.
  const LiveScoreCard = loader({
    '@/lib/api/scorecard': { getSportsScorecard: async () => (replies.length > 1 ? replies.shift() : replies[0]) },
  }, { ...globals, setTimeout: (fn, ms) => setTimeout(fn, ms > 15_000 ? ms : 5) })('src/components/sport-event/LiveScoreCard.tsx').default;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
  try {
    const { container } = render(h(LiveScoreCard, { eventCode: '35826600' }));
    await waitFor(() => assert.deepEqual(texts(container, '.ls-f-goals'), ['2', '1']));
    await waitFor(() => assert.ok(container.querySelector('.ls-f-goal'), 'goal mark drawn'));
    assert.deepEqual(attr(container, '.ls-f-team', 'data-scored'), ['true', 'false']);
  } finally {
    delete document.hidden;
  }
});

test('no score from the server: a quiet note, not an empty card', async () => {
  const { container } = mount(null);
  await waitFor(() => assert.ok(container.querySelector('.ls-empty'), 'note drawn'));
  assert.equal(container.querySelector('.ls-empty').textContent.trim(), 'No live score for this match yet');
  assert.equal(Boolean(container.querySelector('[data-sport]')), false);
});

// ---------------------------------------------------------------- on the event page
const TV = 'https://d3.ullu7.com/embed/{eventId}';
const pageLoader = (features, reply = t20) => loader({
  '@/lib/app-settings': { useAppSettings: () => ({ parsedSettings: { features } }) },
  '@/lib/auth': { useAuth: () => ({ isAuthenticated: false }) },
  '@/lib/api/scorecard': { getSportsScorecard: async () => reply },
}, globals);
const event = { id: 'uuid-1', eventId: 'uuid-1', eventCode: '35826600', name: 'PAK v SL' };

test('the app setting liveScorecardEnabled reaches features; without it the scorecard is off', () => {
  const { parseSettingsArray } = loader({}, globals)('src/lib/app-settings.tsx');
  assert.equal(parseSettingsArray([{ key: 'liveScorecardEnabled', value: 'true' }]).features.liveScorecardEnabled, true);
  assert.equal(parseSettingsArray([{ key: 'appName', value: 'x' }]).features.liveScorecardEnabled, false);
});

test('desktop: with the scorecard on, the Score tab shows the live card and the panel is not switched to TV', async () => {
  const EventSidebar = pageLoader({ liveScorecardEnabled: true, liveTvUrl: TV })('src/components/sport-event/EventSidebar.tsx').default;
  const modes = [];
  const { container } = render(h(EventSidebar, { event, myBets: [], sidebarMode: 'score', onSidebarModeChange: mode => modes.push(mode) }));
  await waitFor(() => assert.ok(container.querySelector('[data-sport]'), 'score drawn'));
  assert.equal(Boolean(container.querySelector('iframe')), false, 'no scorecard iframe');
  assert.deepEqual(modes, [], 'stays on Score');
});

test('phone: tapping Scorecard opens the live card', async () => {
  const MobileScoreTvTabs = pageLoader({ liveScorecardEnabled: true })('src/components/sport-event/MobileScoreTvTabs.tsx').default;
  const { container, getByText } = render(h(MobileScoreTvTabs, { eventId: '35826600' }));
  assert.equal(Boolean(container.querySelector('.ls-card')), false, 'closed until tapped');
  fireEvent.click(getByText('Scorecard'));
  await waitFor(() => assert.ok(container.querySelector('[data-sport]'), 'score drawn'));
});
