// Scorecard + Live TV buttons on the event page (owner 2026-12-18, gamx + asiasport247): a guest who taps Scorecard,
// Live TV or the both-button sees neither: the panel opens on a "please log in" note with a Login now button; signed in, the scorecard is open by default, Live TV
// opens above it (both can be on at once), and the button right of the two switches both on or off in one tap.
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
const TV = 'https://d3.ullu7.com/embed/{eventId}';
const STREAM = 'https://d3.ullu7.com/embed/35826600';
const reply = { success: true, sport: 'football', data: { match: { team1: 'Yokohama FC', team2: 'Urawa', score: '2-1', time: "63'", halfTime: '1-0' } } };
const event = { id: 'uuid-1', eventId: 'uuid-1', eventCode: '35826600', name: 'Yokohama FC v Urawa' };

function setup({ signedIn, features = { liveScorecardEnabled: true, liveTvUrl: TV } }) {
  const logins = [];
  const load = loader({
    '@/lib/app-settings': { useAppSettings: () => ({ parsedSettings: { features } }) },
    '@/lib/auth': { useAuth: () => ({ isAuthenticated: signedIn, openAuthModal: mode => logins.push(mode) }) },
    '@/lib/api/scorecard': { getSportsScorecard: async () => reply },
  }, globals);
  return {
    logins,
    phone: () => render(h(load('src/components/sport-event/MobileScoreTvTabs.tsx').default, { eventId: '35826600' })),
    desktop: (props = {}) => render(h(load('src/components/sport-event/EventSidebar.tsx').default, { event, myBets: [], ...props })),
  };
}

const button = (view, name) => view.getByRole('button', { name });
const pressed = (view, name) => button(view, name).getAttribute('aria-pressed');
const frame = container => container.querySelector('iframe[title="Live TV"]');
const card = container => container.querySelector('.ls-card');
/** True when `first` comes before `second` in the page. */
const before = (first, second) => Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

for (const [where, labels] of [['phone', ['Scorecard', 'Live TV']], ['desktop', ['Scorecard', 'Live TV']]]) {
  const [SCORE, LIVE] = labels;
  const BOTH = 'Scorecard and Live TV';

  test(`${where}, signed out: Scorecard opens a log-in note with a Login now button, not the scorecard`, async () => {
    const { logins, ...mounts } = setup({ signedIn: false });
    const view = mounts[where]();
    assert.equal(Boolean(view.container.querySelector('.score-tv-login')), false, 'nothing open before a tap');

    fireEvent.click(button(view, SCORE));
    const note = view.container.querySelector('.score-tv-login');
    assert.ok(note, 'the panel opens on the note');
    assert.match(note.textContent, /Please log in to follow the live scorecard for this match\./);
    assert.equal(pressed(view, SCORE), 'true');
    assert.deepEqual(logins, [], 'the tap itself opens no login window');
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(Boolean(card(view.container)), false, 'no scorecard before login');
    assert.equal(Boolean(frame(view.container)), false, 'no TV before login');

    fireEvent.click(button(view, 'Login now'));
    assert.deepEqual(logins, ['login']);

    fireEvent.click(button(view, SCORE));
    assert.equal(Boolean(view.container.querySelector('.score-tv-login')), false, 'a second tap folds it away');
  });

  test(`${where}, signed out: Live TV has its own note; the both-button shows one note for both`, () => {
    const { ...mounts } = setup({ signedIn: false });
    const view = mounts[where]();
    fireEvent.click(button(view, LIVE));
    assert.match(view.container.querySelector('.score-tv-login').textContent, /Please log in to watch this match on Live TV\./);
    assert.equal(Boolean(frame(view.container)), false, 'no TV before login');
    fireEvent.click(button(view, LIVE));

    fireEvent.click(button(view, BOTH));
    const notes = view.container.querySelectorAll('.score-tv-login');
    assert.equal(notes.length, 1, 'one note, not two');
    assert.match(notes[0].textContent, /Please log in to watch Live TV and follow the live scorecard for this match\./);
    assert.equal(view.getAllByRole('button', { name: 'Login now' }).length, 1);
    assert.equal(Boolean(card(view.container)), false);
    assert.equal(Boolean(frame(view.container)), false);
  });

  test(`${where}, signed in: the scorecard is open by default, TV is off`, async () => {
    const { logins, ...mounts } = setup({ signedIn: true });
    const view = mounts[where]();
    await waitFor(() => assert.ok(view.container.querySelector('[data-sport]'), 'score drawn'));
    assert.equal(Boolean(frame(view.container)), false, 'TV waits for a tap');
    assert.deepEqual([pressed(view, SCORE), pressed(view, LIVE), pressed(view, BOTH)], ['true', 'false', 'false']);
    assert.deepEqual(logins, []);
  });

  test(`${where}, signed in: Live TV opens above the scorecard, both on at once; each turns off on its own`, async () => {
    const { ...mounts } = setup({ signedIn: true });
    const view = mounts[where]();
    fireEvent.click(button(view, LIVE));
    await waitFor(() => assert.ok(view.container.querySelector('[data-sport]'), 'score drawn'));
    assert.equal(frame(view.container).getAttribute('src'), STREAM);
    assert.ok(before(frame(view.container), card(view.container)), 'TV on top, scorecard under it');
    assert.deepEqual([pressed(view, SCORE), pressed(view, LIVE), pressed(view, BOTH)], ['true', 'true', 'true']);

    fireEvent.click(button(view, SCORE));
    assert.equal(Boolean(card(view.container)), false, 'scorecard off');
    assert.ok(Boolean(frame(view.container)), 'TV stays');
    fireEvent.click(button(view, LIVE));
    assert.equal(Boolean(frame(view.container)), false, 'TV off');
  });

  test(`${where}, signed in: the both-button turns both on, then both off, in one tap each`, async () => {
    const { ...mounts } = setup({ signedIn: true });
    const view = mounts[where]();
    fireEvent.click(button(view, BOTH));
    await waitFor(() => assert.ok(view.container.querySelector('[data-sport]'), 'score drawn'));
    assert.ok(Boolean(frame(view.container)), 'TV on');
    assert.equal(pressed(view, BOTH), 'true');

    fireEvent.click(button(view, BOTH));
    assert.equal(Boolean(card(view.container)), false, 'scorecard off');
    assert.equal(Boolean(frame(view.container)), false, 'TV off');
    assert.deepEqual([pressed(view, SCORE), pressed(view, LIVE), pressed(view, BOTH)], ['false', 'false', 'false']);

    fireEvent.click(button(view, BOTH));
    assert.ok(Boolean(frame(view.container)), 'TV back on');
    assert.ok(Boolean(card(view.container)), 'scorecard back on');
  });
}

test('desktop, signed in: a site with TV but no scorecard opens on TV', () => {
  const { desktop } = setup({ signedIn: true, features: { liveTvUrl: TV } });
  const view = desktop();
  assert.equal(frame(view.container).getAttribute('src'), STREAM);
  assert.equal(pressed(view, 'Scorecard'), 'false');
});

test('desktop: while the side column is hidden (phones) it plays and polls nothing', async () => {
  const { desktop } = setup({ signedIn: true });
  const view = desktop({ offscreen: true });
  fireEvent.click(button(view, 'Live TV'));
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(Boolean(card(view.container)), false, 'no scorecard behind the phone layout');
  assert.equal(Boolean(frame(view.container)), false, 'no hidden stream');
});
