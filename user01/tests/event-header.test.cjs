// Event page header on phones (owner 2026-12-18, asiasport247 screenshot): the 26px match title did not fit beside the
// back button and actions ("Sri Lanka W v Austr..."), so on phones the name moves into the competition card in a smaller
// size, over the sport and league; the top row keeps back, LIVE and the buttons. Desktop keeps the large title.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'Event', 'localStorage']) {
  Object.defineProperty(globalThis, key, { configurable: true, value: key === 'window' ? dom.window : dom.window[key] });
}
const React = require('react');
const { render, cleanup } = require('@testing-library/react');
const { MemoryRouter } = require('react-router-dom');
const { loader, root } = require('./load-source.cjs');
const h = React.createElement;
test.afterEach(() => cleanup());

const globals = { window, document, navigator, localStorage, Node, setTimeout, clearTimeout };
const EventHeader = loader({
  '@/lib/api/user': {},
  '@/hooks/useAppSettings': { useSportsIconStyle: () => 'default' },
  [path.join(root, 'src/components/animations/ConfettiBurst.tsx')]: { __esModule: true, default: () => null },
}, globals)('src/components/sport-event/EventHeader.tsx').default;

const event = {
  id: 'uuid-1', eventId: 'uuid-1', sportName: 'cricket', league: 'Womens One Day Internationals', startTime: '2026-12-18T04:30:00Z',
  homeTeam: { name: 'Sri Lanka W' }, awayTeam: { name: 'Australia W' },
};
const mount = () => render(h(MemoryRouter, null, h(EventHeader, { event, bookmarked: false, onBookmark: () => {}, status: 'live' })));
const css = fs.readFileSync(path.join(root, 'src/components/sport-event/nova-sports-event.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
/** The rules for `selector` inside `@media (max-width: 640px)` blocks, or outside any media block when `phone` is false. */
function rulesFor(selector, phone) {
  const found = [];
  let depth = 0;
  let inPhone = false;
  let phoneDepth = -1;
  const pattern = /([^{}]*)\{|\}/g;
  let match;
  while ((match = pattern.exec(css))) {
    if (match[0] === '}') {
      depth -= 1;
      if (inPhone && depth === phoneDepth) inPhone = false;
      continue;
    }
    const head = match[1].trim();
    // Any at-rule block (@media, @keyframes, @supports) nests rules; only phone-width @media ones count as phone.
    if (head.startsWith('@')) {
      if (head.startsWith('@media') && /max-width:\s*640px/.test(head) && !inPhone) { inPhone = true; phoneDepth = depth; }
      depth += 1;
      continue;
    }
    const close = css.indexOf('}', pattern.lastIndex);
    const body = css.slice(pattern.lastIndex, close);
    const atTop = depth === 0;
    if (head.split(',').map(part => part.trim()).includes(selector) && (phone ? inPhone : atTop)) found.push(body);
    pattern.lastIndex = close + 1;
  }
  return found.join(';');
}

test('one h1 names the match; the competition card carries the name too, over the sport and league', () => {
  const { container } = mount();
  const headings = container.querySelectorAll('h1');
  assert.equal(headings.length, 1);
  assert.equal(headings[0].textContent.replace(/\s+/g, ' ').trim(), 'Sri Lanka W v Australia W');
  const card = container.querySelector('.nova-ev-head-sub');
  const name = card.querySelector('.nova-ev-sub-name');
  assert.ok(name, 'the name sits in the competition card');
  assert.equal(name.textContent.replace(/\s+/g, ' ').trim(), 'Sri Lanka W v Australia W');
  assert.equal(name.getAttribute('aria-hidden'), 'true', 'read once, from the h1');
  const text = card.querySelector('.nova-ev-sub-text');
  assert.deepEqual([...text.children].map(child => child.className), ['nova-ev-sub-name', 'nova-ev-competition'], 'name first, league under it');
  assert.equal(text.querySelector('.nova-ev-competition').textContent, 'Cricket · Womens One Day Internationals');
  assert.ok(container.querySelector('.nova-ev-head-main .nova-ev-live'), 'LIVE stays in the top row');
});

test('phones hide the large title (still read out) and show the smaller name in the card; desktop the other way round', () => {
  assert.match(rulesFor('.nova-ev-sub-name', false), /display:\s*none/, 'desktop: no second name in the card');
  assert.match(rulesFor('.nova-ev-sub-text', false), /display:\s*contents/, 'desktop: the card lays out as before');
  const title = rulesFor('.nova-ev-head-main .nova-ev-title', true);
  assert.match(title, /position:\s*absolute/);
  assert.match(title, /clip-path:\s*inset\(50%\)/, 'visually hidden, not display: none, so the h1 is still read');
  assert.match(rulesFor('.nova-ev-sub-name', true), /display:\s*block/);
  assert.match(rulesFor('.nova-ev-sub-name', true), /font-size:\s*16px/, 'smaller than the 26px title');
  assert.match(rulesFor('.nova-ev-sub-text', true), /display:\s*flex/);
});
