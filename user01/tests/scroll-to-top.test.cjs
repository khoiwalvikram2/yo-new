// Every page opens at its top (owner 2026-12-18): the window is the player site's scroller and a client-side
// navigation kept the old position, so "Sports" clicked in the home footer opened the sports page at its footer.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'Event']) {
  Object.defineProperty(globalThis, key, { configurable: true, value: key === 'window' ? dom.window : dom.window[key] });
}
const React = require('react');
const { render, cleanup, act } = require('@testing-library/react');
const { MemoryRouter, useNavigate } = require('react-router-dom');
const { loader, root } = require('./load-source.cjs');
const h = React.createElement;

const scrolls = [];
dom.window.scrollTo = (...args) => { scrolls.push(args); };
test.afterEach(() => { cleanup(); scrolls.length = 0; document.body.innerHTML = ''; });

const ScrollToTopOnNavigate = loader({}, { window, document })('src/components/ScrollToTopOnNavigate.tsx').default;

/** Mounts the reset under a router at `start` and hands back the router's navigate function. */
function mount(start = '/') {
  let navigate;
  function Grab() { navigate = useNavigate(); return null; }
  render(h(MemoryRouter, { initialEntries: [start] }, h(ScrollToTopOnNavigate), h(Grab)));
  return (to, options) => act(() => { navigate(to, options); });
}
const toTop = () => scrolls.some(([x, y]) => x === 0 && y === 0);

test('opening the site does not move the page', () => {
  mount('/');
  assert.equal(scrolls.length, 0, 'first render left the scroll alone');
});

test('a link to another page opens it at the top', () => {
  const go = mount('/');
  go('/sports');
  assert.ok(toTop(), 'Sports from the home footer starts at the top');
});

test('a new link on the same page also starts at the top (sidebar sport links)', () => {
  const go = mount('/sports');
  go('/sports?sport=cricket');
  assert.ok(toTop(), 'a sidebar sport link scrolled to the top');
});

test('a filter that rewrites the query in place keeps the position', () => {
  const go = mount('/sports?sport=cricket');
  go('/sports?sport=cricket&league=IPL', { replace: true });
  assert.equal(scrolls.length, 0, 'the league filter did not move the page');
});

test('clicking the link of the page already open goes to the top', () => {
  const go = mount('/sports');
  go('/sports', { replace: true });
  assert.ok(toTop(), 'the same link clicked again scrolled to the top');
});

test('a redirect to another page with replace starts at the top', () => {
  const go = mount('/bonus');
  go('/', { replace: true });
  assert.ok(toTop(), 'the redirect home scrolled to the top');
});

test('back and forward leave the position to the browser', () => {
  const go = mount('/');
  go('/sports');
  scrolls.length = 0;
  go(-1);
  assert.equal(scrolls.length, 0, 'back did not force the top');
});

test('a link to a section opens the page at that section', () => {
  const section = document.createElement('section');
  section.id = 'responsible';
  let seen = 0;
  section.scrollIntoView = () => { seen += 1; };
  document.body.appendChild(section);
  const go = mount('/');
  go('/terms#responsible');
  assert.equal(seen, 1, 'the responsible-gaming section was scrolled into view');
  assert.equal(scrolls.length, 0, 'the page was not sent to the top instead');
});

test('a section link whose section is missing still starts at the top', () => {
  const go = mount('/');
  go('/terms#nowhere');
  assert.ok(toTop(), 'no section, so the top');
});

test('every page of the player layout gets the reset', () => {
  const layout = fs.readFileSync(path.join(root, 'src/layouts/MainLayout.tsx'), 'utf8');
  assert.match(layout, /import ScrollToTopOnNavigate from ["']\.\.\/components\/ScrollToTopOnNavigate["']/);
  assert.match(layout, /<ScrollToTopOnNavigate \/>/);
});
