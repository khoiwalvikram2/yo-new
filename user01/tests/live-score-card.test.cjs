// The live scorecard on the event page (owner 2026-12-17, asiasport247): the server proxies the provider's JSON
// (sportsScorecard, the provider answers only whitelisted server IPs) and user01 draws it in its own look, not gw's:
// stacked team rows with the score on the right, run-rate cells, this over as tiles, then batters and bowler.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'Event', 'localStorage']) {
  Object.defineProperty(globalThis, key, { configurable: true, value: key === 'window' ? dom.window : dom.window[key] });
}
const React = require('react');
const { render, cleanup, waitFor } = require('@testing-library/react');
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

test('cricket: both sides with score and overs, the batting side marked, the chase and the rates', async () => {
  const { container, calls } = mount(t20);
  await waitFor(() => assert.ok(container.querySelector('.ls-team'), 'score drawn'));
  assert.deepEqual(calls, ['35826600'], 'asked the server for this event code');
  assert.deepEqual(texts(container, '.ls-team-name'), ['PAK', 'SL']);
  assert.deepEqual(texts(container, '.ls-team-score'), ['168/8', '107/2']);
  assert.deepEqual(texts(container, '.ls-team-overs'), ['20.0 ov', '11.4 ov']);
  assert.deepEqual([...container.querySelectorAll('.ls-team')].map(row => row.getAttribute('data-batting')), ['false', 'true']);
  assert.equal(container.querySelector('.ls-status').textContent.trim(), 'SL need 62 off 50');
  assert.deepEqual(texts(container, '.ls-stat'), ['CRR8.4', 'RRR7.44', 'Target169']);
  assert.equal(container.querySelector('.ls-last').textContent.trim(), 'FOUR');
  assert.equal(container.querySelector('.ls-last').getAttribute('data-kind'), 'four');
});

test('cricket: this over as tiles with the balls still to come, then batters and bowler', async () => {
  const { container } = mount(t20);
  await waitFor(() => assert.ok(container.querySelector('.ls-ball'), 'over drawn'));
  const balls = [...container.querySelectorAll('.ls-ball')];
  assert.deepEqual(balls.map(ball => ball.textContent.trim()), ['4', '1', '0', 'W', '', '']);
  assert.deepEqual(balls.map(ball => ball.getAttribute('data-kind')), ['four', 'run', 'dot', 'wicket', 'next', 'next']);
  assert.match(container.querySelector('.ls-over-label').textContent, /Over 12/);
  assert.deepEqual(texts(container, '.ls-player-name'), ['Kusal Mendis', 'Kamindu Mendis', 'Salman Mirza']);
  assert.deepEqual([...container.querySelectorAll('.ls-player')].map(row => row.getAttribute('data-strike')), ['true', 'false', 'false']);
  assert.deepEqual(texts(container, '.ls-player-main'), ['49 (32)', '14 (10)', '1-21']);
  assert.match(container.textContent, /Partnership\s*33 \(22\)/);
  assert.match(container.textContent, /Last wicket\s*Sineth Jayawardena 38 \(26\)/);
});

test('tennis: a row per player with the server marked, games per set and the points', async () => {
  const { container } = mount(tennis);
  await waitFor(() => assert.ok(container.querySelector('.ls-team'), 'score drawn'));
  assert.deepEqual(texts(container, '.ls-team-name'), ['Casper Ruud', 'Felix Auger-Aliassime']);
  assert.deepEqual([...container.querySelectorAll('.ls-team')].map(row => row.getAttribute('data-serving')), ['false', 'true']);
  assert.deepEqual(texts(container, '.ls-team:first-of-type .ls-set'), ['6', '2']);
  assert.deepEqual(texts(container, '.ls-points'), ['30', '40']);
  assert.match(container.querySelector('.ls-head').textContent, /Set 2/);
});

test('football: goals per team, the clock and the half-time score', async () => {
  const { container } = mount(football);
  await waitFor(() => assert.ok(container.querySelector('.ls-team'), 'score drawn'));
  assert.deepEqual(texts(container, '.ls-team-name'), ['Yokohama FC', 'Urawa']);
  assert.deepEqual(texts(container, '.ls-goals'), ['2', '1']);
  assert.equal(container.querySelector('.ls-clock').textContent.trim(), "63'");
  assert.match(container.textContent, /HT\s*1-0/);
});

test('no score from the server: a quiet note, not an empty card', async () => {
  const { container } = mount(null);
  await waitFor(() => assert.ok(container.querySelector('.ls-empty'), 'note drawn'));
  assert.equal(container.querySelector('.ls-empty').textContent.trim(), 'No live score for this match yet');
  assert.equal(Boolean(container.querySelector('.ls-team')), false);
});

// ---------------------------------------------------------------- on the event page
const TV = 'https://livetv.diamondcricketid.com/tvtest?eventid={eventId}';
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
  await waitFor(() => assert.ok(container.querySelector('.ls-team'), 'score drawn'));
  assert.equal(Boolean(container.querySelector('iframe')), false, 'no scorecard iframe');
  assert.deepEqual(modes, [], 'stays on Score');
});

test('phone: tapping Scorecard opens the live card', async () => {
  const MobileScoreTvTabs = pageLoader({ liveScorecardEnabled: true })('src/components/sport-event/MobileScoreTvTabs.tsx').default;
  const { container, getByText } = render(h(MobileScoreTvTabs, { eventId: '35826600' }));
  assert.equal(Boolean(container.querySelector('.ls-card')), false, 'closed until tapped');
  require('@testing-library/react').fireEvent.click(getByText('Scorecard'));
  await waitFor(() => assert.ok(container.querySelector('.ls-team'), 'score drawn'));
});
