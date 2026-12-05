// The home page Crash Zone (owner 2026-12-05: "as on gw"): the admin's Crash zone categories (type CRASH), else the
// usual `crash-games` category, else no section. A dark panel with a crash round in a graph, the games in rows / a
// mosaic, and "See all" opening every game in place.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { loader, root } = require('./load-source.cjs');

const english = loader()('src/lib/i18n/locales/en.ts').en.translation;
function translate(key, options) {
  const text = key.split('.').reduce((value, part) => value?.[part], english) ?? options?.defaultValue ?? key;
  return String(text).replace(/\{\{(\w+)\}\}/g, (_, name) => String(options?.[name] ?? ''));
}
async function until(check, timeout = 3000) {
  const end = Date.now() + timeout;
  for (;;) {
    try { return check(); } catch (error) { if (Date.now() > end) throw error; }
    await new Promise(resolve => setTimeout(resolve, 20));
  }
}
function browser() {
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
  for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement, Node: dom.window.Node, Event: dom.window.Event })) {
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
  dom.window.HTMLElement.prototype.scrollIntoView = function scrollIntoView() {};
  return dom;
}

const game = (id, extra = {}) => ({ id: String(id), gameId: `external-${id}`, title: `Tenant game ${id}`, provider: 'Tenant provider', imageUrl: `/crash-${id}.webp`, ...extra });
const page = (data, { total = data.length, hasMore = false, code = 200 } = {}) => ({ meta: { code, total, hasMore }, data });

/* ------------------------------------------------------------------ the games */

function gamesHarness(respond) {
  const dom = browser();
  const { render } = require('@testing-library/react');
  const calls = [];
  const observed = {};
  const load = loader({
    'react-i18next': { useTranslation: () => ({ t: translate }) },
    [path.join(root, 'src/lib/api/user.ts')]: {
      getCasinoGames: async input => { calls.push(JSON.parse(JSON.stringify(input))); return respond(input, calls.length); },
      getCasinoCategories: () => { throw new Error('the Crash Zone asks for its type, then one named category; never the lobby list'); },
    },
  }, { window: dom.window, document: dom.window.document, setTimeout, clearTimeout });
  const { useCrashGames } = load('src/components/casino/useCrashGames.ts');
  function Probe() {
    observed.current = useCrashGames();
    return React.createElement('div');
  }
  const view = render(React.createElement(Probe));
  return { calls, get state() { return observed.current; }, close() { view.unmount(); dom.window.close(); } };
}

test('Crash Zone games come from the admin\'s Crash zone categories, with the reported total', async () => {
  const view = gamesHarness(() => page([game(1), game(2), game(3)], { total: 3 }));
  try {
    await until(() => assert.equal(view.state.loading, false));
    assert.deepEqual(view.calls, [{ categoryType: 'CRASH', page: 1, limit: 20 }], 'one typed request, no lobby filter');
    assert.deepEqual(Array.from(view.state.items, item => item.gameId), ['external-1', 'external-2', 'external-3']);
    assert.equal(view.state.total, 3);
    assert.equal(view.state.error, null);
  } finally { view.close(); }
});

test('with no Crash zone category the section falls back to the crash-games category, and pages through it', async () => {
  const view = gamesHarness(input => input.categoryType === 'CRASH' ? page([]) : input.page === 1
    ? page(Array.from({ length: 20 }, (_, index) => game(index + 1)), { total: 22, hasMore: true })
    : page([game(1), game(21), game(22)], { total: 22 }));
  try {
    await until(() => assert.equal(view.state.items.length, 20));
    assert.deepEqual(view.calls, [{ categoryType: 'CRASH', page: 1, limit: 20 }, { category: 'crash-games', page: 1, limit: 20 }]);
    assert.equal(view.state.total, 22);
    assert.equal(view.state.hasMore, true);
    view.state.loadMore();
    await until(() => assert.equal(view.state.items.length, 22));
    assert.deepEqual(view.calls[2], { category: 'crash-games', page: 2, limit: 20 }, 'later pages stay on the source that answered');
    assert.equal(view.state.hasMore, false);
  } finally { view.close(); }
});

test('a Crash Zone with nothing to show is left out quietly; only a later page reports a failure, with a retry', async () => {
  const quiet = gamesHarness(input => { if (input.categoryType) throw new Error('offline'); return page([], { code: 500 }); });
  try {
    await until(() => assert.equal(quiet.state.loading, false));
    assert.equal(quiet.calls.length, 2);
    assert.equal(quiet.state.items.length, 0);
    assert.equal(quiet.state.error, null, 'no error banner for a section that may not exist');
  } finally { quiet.close(); }

  let failNext = true;
  const later = gamesHarness(input => {
    if (input.page === 1) return page([game(1)], { total: 2, hasMore: true });
    if (failNext) { failNext = false; throw new Error('offline'); }
    return page([game(2)], { total: 2 });
  });
  try {
    await until(() => assert.equal(later.state.items.length, 1));
    later.state.loadMore();
    await until(() => assert.equal(later.state.error, translate('nova.casinoLoadError')));
    later.state.retry();
    await until(() => assert.equal(later.state.items.length, 2));
    assert.equal(later.state.error, null);
  } finally { later.close(); }
});

/* ------------------------------------------------------------------ the section */

const zoneItem = (id, extra = {}) => ({ id: String(id), gameId: `external-${id}`, title: `Crash game ${id}`, provider: `Studio ${id}`, image: `/crash-${id}.webp`, ...extra });
function zoneLoad(state, launchIds = [], globals = {}) {
  const hook = { items: [], total: null, loading: false, error: null, hasMore: false, loadMore() {}, retry() {}, ...state };
  return loader({
    'react-i18next': { useTranslation: () => ({ t: translate }) },
    [path.join(root, 'src/components/casino/useCrashGames.ts')]: { useCrashGames: () => hook },
    [path.join(root, 'src/components/casino/useLaunchGame.ts')]: { useLaunchGame: gameId => { launchIds.push(gameId); return { launch() {}, loading: false, error: null }; } },
  }, globals)('src/components/nova/exchange-home/CrashZone.tsx').default;
}

test('the Crash Zone: night panel, crash round, a 20-game mosaic with every fifth game big, and See all', () => {
  assert.equal(renderToStaticMarkup(React.createElement(zoneLoad({}))), '', 'no games, no section');
  assert.equal(renderToStaticMarkup(React.createElement(zoneLoad({ loading: true }))), '', 'no skeleton for a section that may not exist');

  const items = Array.from({ length: 23 }, (_, index) => zoneItem(index + 1, index === 0 ? { image: '' } : {}));
  const launchIds = [];
  const html = renderToStaticMarkup(React.createElement(zoneLoad({ items, total: 23 }, launchIds)));
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM(html);
  try {
    const document = dom.window.document;
    const section = document.querySelector('section.cz[data-real-adapter="crash-zone"]');
    assert.ok(section, 'the section renders');
    assert.equal(section.querySelector('h2').textContent, 'Crash Games');
    assert.equal(section.getAttribute('aria-labelledby'), section.querySelector('h2').id);
    assert.equal(section.querySelector('.cz-tagline').textContent, 'Ride the rocket. Cash out before it crashes.');
    assert.equal(section.querySelector('.cz-pill').textContent, 'Crash zone');

    const seeAll = section.querySelector('.cz-see-all');
    assert.equal(seeAll.getAttribute('aria-expanded'), 'false');
    assert.match(seeAll.textContent, /^See all\s*23$/);
    assert.equal(document.getElementById(seeAll.getAttribute('aria-controls'))?.classList.contains('cz-track'), true, 'See all controls the games row');
    assert.deepEqual([...section.querySelectorAll('.cz-arrows button')].map(button => button.getAttribute('aria-label')), ['Scroll Crash Games left', 'Scroll Crash Games right']);

    const cells = [...section.querySelectorAll('.cz-grid > .cz-cell')];
    assert.equal(cells.length, 20, 'the row holds the first 20 games');
    assert.deepEqual(cells.flatMap((cell, index) => cell.classList.contains('is-big') ? [index] : []), [0, 5, 10, 15]);
    assert.equal(section.querySelectorAll('.cz-top-pick').length, 4);
    assert.equal(cells[1].querySelector('button.cz-tile').getAttribute('aria-label'), 'Play Crash game 2 by Studio 2');
    assert.equal(cells[1].querySelector('.cz-caption strong').textContent, 'Crash game 2');
    assert.equal(cells[0].querySelector('img'), null, 'a game with no picture shows the dice, not a broken image');
    assert.ok(cells[0].querySelector('.cz-art-placeholder svg'));

    const tile = section.querySelector('.cz-grid > .cz-see-all-tile');
    assert.ok(tile, 'the row ends with a See all tile');
    assert.match(tile.textContent, /\+11 more games/, 'phones show the first 12, so 11 more of 23');
    assert.equal(section.querySelector('.cz-grid.is-one-row'), null);

    const graph = section.querySelector('.cz-graph');
    assert.equal(graph.dataset.phase, 'fly');
    assert.equal(graph.querySelector('.cz-mult').textContent, '1.00x');
    assert.equal(graph.querySelector('.cz-status').textContent, 'Flying');
    assert.equal(graph.querySelectorAll('.cz-graph-shot').length, 8, 'eight games with a picture take turns in the round');
    assert.equal(graph.querySelector('.cz-graph-shot.is-current img').getAttribute('src'), '/crash-2.webp', 'the first game with a picture flies first');
    assert.equal(graph.querySelector('button.cz-graph-open').getAttribute('aria-label'), 'Play Crash game 2 by Studio 2');
    assert.equal(graph.querySelector('.cz-graph-name').textContent, 'Crash game 2');
    assert.ok(graph.querySelector('svg.cz-graph-svg path.cz-curve'));
    assert.ok(launchIds.includes('external-2') && launchIds.includes('external-20') && !launchIds.includes('external-21'), 'tiles open the games they show');
  } finally { dom.window.close(); }

  const pair = renderToStaticMarkup(React.createElement(zoneLoad({ items: [zoneItem(1), zoneItem(2)], total: 2 })));
  assert.match(pair, /class="cz-grid is-one-row"/, 'two games make one row');
});

test('See all opens every game in place, loads more, and Show less returns to the round', async () => {
  const dom = browser();
  const { render, fireEvent } = require('@testing-library/react');
  let more = 0;
  const items = Array.from({ length: 3 }, (_, index) => zoneItem(index + 1));
  const CrashZone = zoneLoad({ items, total: 30, hasMore: true, loadMore() { more += 1; } }, [], { window: dom.window, document: dom.window.document, setTimeout, clearTimeout, performance });
  const view = render(React.createElement(CrashZone));
  try {
    const section = () => dom.window.document.querySelector('section.cz');
    // No animation frames here: the round shows one still frame in flight (round 4 crashes at 3.14x).
    await until(() => assert.equal(section().querySelector('.cz-mult').textContent, '3.14x'));
    assert.equal(section().querySelector('.cz-graph').dataset.tier, '2');
    assert.equal(section().querySelector('.cz-status').textContent, 'Cash out in time');
    assert.match(section().querySelector('.cz-curve').getAttribute('d'), /^M/);

    fireEvent.click(section().querySelector('.cz-see-all-tile'));
    await until(() => assert.equal(section().classList.contains('is-expanded'), true));
    const seeAll = section().querySelector('.cz-see-all');
    assert.equal(seeAll.getAttribute('aria-expanded'), 'true');
    assert.match(seeAll.textContent, /Show less/);
    assert.equal(section().querySelectorAll('.cz-all-grid > .cz-cell.is-card').length, 3);
    assert.equal(section().querySelector('.cz-graph'), null, 'the full list replaces the round');
    assert.equal(section().querySelector('.cz-arrows'), null);
    fireEvent.click(section().querySelector('.cz-more'));
    assert.equal(more, 1, 'More games asks for the next page');

    fireEvent.click(seeAll);
    await until(() => assert.equal(section().classList.contains('is-expanded'), false));
    assert.ok(section().querySelector('.cz-graph'), 'the round is back');
  } finally { view.unmount(); dom.window.close(); }
});

test('the home places the Crash Zone under the matches, above the Casino lounge, only with casino on', () => {
  const fs = require('node:fs');
  const home = fs.readFileSync(path.join(root, 'src/components/nova/exchange-home/NovaExchangeHome.tsx'), 'utf8');
  assert.match(home, /features\.sportsEnabled && <SportsGames[^\n]*\n\s*\{features\.casinoEnabled && <>\s*\{\/\*[^*]*\*\/\}\s*<CrashZone \/>\s*<CasinoLounge \/>/);
});
