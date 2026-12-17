// Live TV on the event page (owner 2026-12-17, asiasport247): the stream URL comes from the server's LIVE_TV_URL
// (app setting `liveTvUrl`, a template such as https://livetv.diamondcricketid.com/tvtest?eventid={eventId}); the
// event's provider code (eventCode, e.g. 35826600) goes in place of {eventId}. A site whose server has no LIVE_TV_URL
// shows no stream, as before.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'Event', 'localStorage']) {
  Object.defineProperty(globalThis, key, { configurable: true, value: key === 'window' ? dom.window : dom.window[key] });
}
const React = require('react');
const { render, cleanup, fireEvent } = require('@testing-library/react');
const { loader } = require('./load-source.cjs');
const h = React.createElement;
test.afterEach(() => cleanup());

const globals = { window, document, navigator, localStorage, Node, setTimeout, clearTimeout };
const TEMPLATE = 'https://livetv.diamondcricketid.com/tvtest?eventid={eventId}';
const STREAM = 'https://livetv.diamondcricketid.com/tvtest?eventid=35826600';

const withSettings = features => loader({
  '@/lib/app-settings': { useAppSettings: () => ({ parsedSettings: { features } }) },
  '@/lib/auth': { useAuth: () => ({ isAuthenticated: false }) },
}, globals);

test('the event code goes into the server URL in place of {eventId}', () => {
  const { buildLiveTvUrl } = loader({}, globals)('src/lib/sportsStreamUrls.ts');
  assert.equal(buildLiveTvUrl(TEMPLATE, '35826600'), STREAM);
  assert.equal(buildLiveTvUrl(TEMPLATE, ' 35826600 '), STREAM, 'the id is trimmed');
  assert.equal(buildLiveTvUrl('https://livetv.diamondcricketid.com/tvtest', '35826600'), STREAM, 'no placeholder: sent as eventid');
  assert.equal(buildLiveTvUrl(TEMPLATE, 'a b&c'), 'https://livetv.diamondcricketid.com/tvtest?eventid=a%20b%26c');
  assert.equal(buildLiveTvUrl(TEMPLATE, ''), '');
  assert.equal(buildLiveTvUrl('', '35826600'), '');
  assert.equal(buildLiveTvUrl(null, '35826600'), '');
});

test('the app setting liveTvUrl reaches features.liveTvUrl; without it there is none', () => {
  const { parseSettingsArray } = loader({}, globals)('src/lib/app-settings.tsx');
  assert.equal(parseSettingsArray([{ key: 'liveTvUrl', value: TEMPLATE }]).features.liveTvUrl, TEMPLATE);
  assert.equal(parseSettingsArray([{ key: 'appName', value: 'x' }]).features.liveTvUrl ?? null, null);
});

const event = { id: 'uuid-1', eventId: 'uuid-1', eventCode: '35826600', name: 'A v B' };

test('desktop: the TV tab plays the stream for the event code', () => {
  const EventSidebar = withSettings({ liveTvUrl: TEMPLATE, liveTvAndScoreCardEnabled: false })('src/components/sport-event/EventSidebar.tsx').default;
  const { container } = render(h(EventSidebar, { event, myBets: [], sidebarMode: 'tv', onSidebarModeChange: () => {} }));
  const frame = container.querySelector('iframe[title="Live TV"]');
  assert.ok(Boolean(frame), 'a Live TV iframe is shown');
  assert.equal(frame.getAttribute('src'), STREAM);
});

test('desktop: with TV but no scorecard the panel opens on TV', () => {
  const EventSidebar = withSettings({ liveTvUrl: TEMPLATE, liveTvAndScoreCardEnabled: false })('src/components/sport-event/EventSidebar.tsx').default;
  const modes = [];
  render(h(EventSidebar, { event, myBets: [], sidebarMode: 'score', onSidebarModeChange: mode => modes.push(mode) }));
  assert.deepEqual(modes, ['tv']);
});

test('desktop: a site without LIVE_TV_URL shows no stream and stays on Score', () => {
  const EventSidebar = withSettings({ liveTvAndScoreCardEnabled: false })('src/components/sport-event/EventSidebar.tsx').default;
  const modes = [];
  const { container } = render(h(EventSidebar, { event, myBets: [], sidebarMode: 'tv', onSidebarModeChange: mode => modes.push(mode) }));
  assert.equal(Boolean(container.querySelector('iframe')), false, 'no iframe');
  assert.match(container.textContent, /Not available for this site\./);
  assert.deepEqual(modes, []);
});

test('phone: tapping Live TV opens the stream for the event code', () => {
  const MobileScoreTvTabs = withSettings({ liveTvUrl: TEMPLATE, liveTvAndScoreCardEnabled: false })('src/components/sport-event/MobileScoreTvTabs.tsx').default;
  const { container, getByText } = render(h(MobileScoreTvTabs, { eventId: '35826600' }));
  assert.equal(Boolean(container.querySelector('iframe')), false, 'closed until tapped');
  fireEvent.click(getByText('Live TV'));
  const frame = container.querySelector('iframe[title="Live TV"]');
  assert.ok(Boolean(frame), 'a Live TV iframe is shown');
  assert.equal(frame.getAttribute('src'), STREAM);
});
