// The Live Casino / Slots lobby (Matchbook theme): page bar, category tabs, toolbar, rows,
// See All grid, search results, the signed-in Recent/Favourites rows and the lobby states; and the
// Featured Lounge (owner 2026-12-05, mockup C): the category rail, the top band and the row shapes.
// Components run in the source VM (tests/load-source.cjs) with hooks shimmed by hand, like the
// top-casino harness in nova-integration.test.cjs: state survives re-renders, effects run on demand.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { loader, root } = require('./load-source.cjs');

const english = loader()('src/lib/i18n/locales/en.ts').en.translation;
function t(key, options = {}) {
  const found = key.split('.').reduce((value, part) => value?.[part], english);
  const text = typeof found === 'string' ? found : options.defaultValue ?? key;
  return text.replace(/\{\{(\w+)\}\}/g, (_, name) => String(options[name] ?? ''));
}
const file = relative => path.join(root, relative);
const flush = () => new Promise(resolve => setImmediate(resolve));
const marker = name => ({ __esModule: true, default: props => React.createElement('div', { 'data-stub': name, 'data-props': JSON.stringify(props, (key, value) => typeof value === 'function' ? undefined : value) }) });

function harness(relative, props, { api = {}, stubs = {}, search = '', immediateTimers = false } = {}) {
  const states = [];
  let effects = [];
  let cursor = 0;
  const hooks = {
    ...React,
    useState(initial) {
      const index = cursor++;
      if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial;
      return [states[index], value => { states[index] = typeof value === 'function' ? value(states[index]) : value; }];
    },
    useEffect(callback) { effects.push(callback); },
    useRef(initial) { return { current: initial }; },
    useCallback(callback) { return callback; },
    useMemo(factory) { return factory(); },
  };
  const listeners = new Map();
  const window = {
    innerWidth: 1280,
    innerHeight: 900,
    addEventListener(name, handler) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(handler); },
    removeEventListener(name, handler) { listeners.get(name)?.delete(handler); },
    dispatchEvent(event) { listeners.get(event.type)?.forEach(handler => handler(event)); },
    matchMedia: () => ({ matches: true }),
    scrollTo() {},
  };
  const load = loader({
    react: hooks,
    'react-i18next': { useTranslation: () => ({ t }) },
    'react-router-dom': { useLocation: () => ({ pathname: '/casino', search }), useNavigate: () => () => {} },
    [file('src/lib/api/user.ts')]: api,
    [file('src/components/casino/CasinoCard.tsx')]: { __esModule: true, default: ({ item }) => React.createElement('div', { 'data-game': item.title }) },
    ...stubs,
  }, {
    window,
    document: { getElementById: () => null },
    IntersectionObserver: class { observe() {} disconnect() {} },
    CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options?.detail; } },
    URLSearchParams,
    setTimeout: immediateTimers ? callback => { callback(); return 0; } : setTimeout,
    clearTimeout,
    requestAnimationFrame(callback) { callback(); return 1; },
    cancelAnimationFrame() {},
  });
  const Component = load(relative).default;
  const render = () => { cursor = 0; effects = []; return renderToStaticMarkup(React.createElement(() => Component(props))); };
  const runEffects = () => effects.map(effect => effect()).filter(Boolean);
  return { render, runEffects, states, window };
}

const game = (title, extra = {}) => ({ id: title, gameId: title.toLowerCase().replace(/\s+/g, '-'), title, provider: 'Evolution', imageUrl: `/${title}.webp`, category: 'live', ...extra });

test('category tabs: All first, counts or a dash, the active tab marked', () => {
  const tabs = [
    { id: 'all', name: 'All', count: 248, iconData: null },
    { id: 'roulette', name: 'Roulette', count: 42, iconData: 'AAAA' },
    { id: 'baccarat', name: 'Baccarat', count: null, iconData: null },
  ];
  const html = harness('src/components/casino/LobbyTabs.tsx', { tabs, active: 'roulette', onSelect() {}, label: 'Game categories' }).render();
  assert.match(html, /class="nova-ex-sport-tabs-wrap nova-lobby-tabs"/);
  assert.match(html, /role="group" aria-label="Game categories"/);
  assert.match(html, /data-tab="all"[^>]*aria-pressed="false"[^>]*>.*?<span>All<\/span><small>248<\/small>/);
  assert.match(html, /data-tab="roulette" class="active" aria-pressed="true"[^>]*><img src="data:image\/png;base64,AAAA"/);
  assert.match(html, /<span>Baccarat<\/span><small>–<\/small>/);
});

test('lobby tile wraps the shared CasinoCard and hands the hover label to the stylesheet', () => {
  const item = { title: 'Speed Roulette', provider: 'Evolution', gameId: 'speed' };
  const html = harness('src/components/casino/LobbyTile.tsx', { item }).render();
  assert.equal(html, '<div class="nova-lobby-tile" style="--lobby-play-label:&quot;Play Now&quot;"><div data-game="Speed Roulette"></div></div>');
  const css = fs.readFileSync(file('src/components/casino/casino-lobby.css'), 'utf8');
  assert.match(css, /\.nova-lobby \.nova-game-art::after \{\s*content: var\(--lobby-play-label, "Play Now"\);/);
  assert.match(css, /\.nova-lobby \.nova-game-card:hover \.nova-game-art::after,\s*\.nova-lobby \.nova-game-art:focus-visible::after \{ opacity: 1;/);
});

test('category rows run two lines from six games, filled column by column; shorter rows stay on one line', () => {
  const games = count => Array.from({ length: count }, (_, index) => ({ title: `Game ${index + 1}`, provider: 'Studio', gameId: `g${index + 1}` }));
  const render = count => harness('src/components/casino/CategorySlider.tsx', { items: games(count), catId: 'slots' }).render();
  const tiles = html => (html.match(/class="nova-lobby-tile"/g) || []).length;
  assert.match(render(6), /<div id="slider-slots" class="nova-ex-strip-track nova-lobby-track is-two-row">/);
  assert.match(render(5), /<div id="slider-slots" class="nova-ex-strip-track nova-lobby-track">/, 'five games: one line');
  assert.equal(tiles(render(40)), 24, 'the row holds 24 games; See All opens the rest');
  // The tiles stay in catalogue order: CSS (grid-auto-flow: column) places 1 over 2, 3 over 4, and so on.
  assert.match(render(6), /data-game="Game 1"[\s\S]*data-game="Game 2"[\s\S]*data-game="Game 6"/);
  const css = fs.readFileSync(file('src/components/casino/casino-lobby.css'), 'utf8');
  assert.match(css, /\.nova-lobby-track\.is-two-row \{ display: grid; grid-auto-flow: column; grid-template-rows: repeat\(2, auto\); grid-auto-columns: calc\(\(100% - 4 \* 16px\) \/ 5\);/);
  assert.match(css, /@container lobby \(max-width: 899px\) \{[^}]*\}[^@]*\.nova-lobby-track\.is-two-row \{ grid-auto-columns: calc\(\(100% - 3 \* 12px\) \/ 3\.3\);/);
  assert.match(css, /@container lobby \(max-width: 639px\) \{[\s\S]*\.nova-lobby-track\.is-two-row \{ grid-auto-columns: calc\(\(100% - 2 \* 10px\) \/ 2\.3\);/);
});

test('the Casino lobby reads the Casino tab too, everywhere it asks, and leaves out a category with no games (owner 2026-12-05)', async () => {
  const calls = [];
  const api = {
    getCasinoCategories: async args => { calls.push(['categories', { ...args }]); return { data: [{ name: 'Live Roulette' }, { name: 'Crash Games' }, { name: 'Indian Games' }] }; },
    getCasinoGames: async args => {
      calls.push(['games', { ...args }]);
      return args.category === 'Indian Games' ? { data: [], meta: { total: 0 } } : { data: [game(`${args.category} pick`)], meta: { total: 1, page: 1, hasMore: false } };
    },
    getCasinoSummary: async args => { calls.push(['summary', { ...args }]); return { data: [] }; },
  };
  const lobby = harness('src/components/casino/CategorySections.tsx', {}, { api });
  lobby.render();
  lobby.runEffects();
  await flush();
  const html = lobby.render();
  assert.match(html, /<section id="cat-live-roulette"/);
  assert.match(html, /<section id="cat-crash-games"[\s\S]*data-game="Crash Games pick"/, 'a Casino-tab category is a row with its games');
  assert.doesNotMatch(html, /id="cat-indian-games"/, 'an empty category is no row');
  assert.ok(calls.length >= 4);
  for (const [kind, args] of calls) {
    assert.equal(args.liveOnly, true, kind);
    assert.equal(args.includeCasinoTab, true, kind);
  }
  // The search box, the lobby total and See All's next pages ask for the same games.
  const sources = ['CasinoSearch.tsx', 'useLobbyTotal.ts', 'CategorySections.tsx'].map(name => fs.readFileSync(file(`src/components/casino/${name}`), 'utf8'));
  // Both search requests, and the provider drawer's list (owner 2026-12-19: only providers with a game here).
  assert.equal((sources[0].match(/liveOnly: true, includeCasinoTab: true/g) || []).length, 3, 'both search requests and the providers');
  assert.match(sources[0], /getCasinoCategories\(\{ liveOnly: !slotsOnly, slotsOnly, includeCasinoTab: !slotsOnly \}\)/);
  assert.match(sources[1], /\{ liveOnly: true, includeCasinoTab: true \}/);
  assert.match(sources[2], /liveOnly: !slotsOnly, slots: slotsOnly, \.\.\.\(slotsOnly \? \{\} : \{ includeCasinoTab: true \}\)/);
  // Slots never sends the new argument, so it keeps working against a backend without it.
  const apiSource = fs.readFileSync(file('src/lib/api/user.ts'), 'utf8');
  assert.match(apiSource, /const casinoTab = params\?\.includeCasinoTab === true/);
  assert.match(apiSource, /casinoTab \? \{ liveOnly: params\?\.liveOnly, slotsOnly: params\?\.slotsOnly, includeCasinoTab: true \} : \{ liveOnly: params\?\.liveOnly, slotsOnly: params\?\.slotsOnly \}/);
});

test('live rows: labelled panel with count, See All and arrows over one row of tiles', async () => {
  const reported = [];
  const api = {
    getCasinoCategories: async () => ({ data: [{ name: 'Roulette' }, { name: 'Andar Bahar', iconData: 'data:image/png;base64,BBBB' }] }),
    getCasinoGames: async ({ category }) => category === 'Roulette'
      ? { data: [game('Speed Roulette'), game('Auto Roulette')], meta: { total: 42, page: 1, hasMore: true } }
      : { data: [game('Andar Bahar')], meta: { total: 18, page: 1, hasMore: true } },
    getCasinoSummary: async () => ({ data: [] }),
  };
  const lobby = harness('src/components/casino/CategorySections.tsx', { onCategoriesChange: rows => reported.push(rows) }, { api });
  assert.match(lobby.render(), /role="status" aria-label="Loading games"/);
  lobby.runEffects();
  await flush();

  const html = lobby.render();
  assert.match(html, /<section id="cat-roulette" class="nova-lobby-section" aria-labelledby="cat-title-roulette"><header class="nova-ex-section-head">/);
  assert.match(html, /<h2 id="cat-title-roulette">Roulette<\/h2><span class="nova-ex-section-count">42<\/span>/);
  assert.match(html, /aria-expanded="false" aria-controls="cat-body-roulette">See All<\/button>/);
  assert.match(html, /aria-label="Scroll left" aria-controls="slider-roulette"/);
  assert.match(html, /<div id="slider-roulette" class="nova-ex-strip-track nova-lobby-track">/);
  assert.match(html, /<div class="nova-lobby-tile" style="[^"]*"><div data-game="Speed Roulette">/);
  assert.match(html, /<span class="nova-lobby-cat-icon" aria-hidden="true"><img src="data:image\/png;base64,BBBB"/);
  assert.match(html, /<div id="slider-andar-bahar" class="nova-ex-strip-track nova-lobby-track is-poster">/, 'Indian card games are poster rows');

  // The harness re-runs every effect (it has no dependency tracking), so the rows reload once; let them settle.
  lobby.runEffects();
  await flush();
  // Rows are built inside the source VM (another realm), so compare plain copies.
  assert.deepEqual(JSON.parse(JSON.stringify(reported.at(-1))), [
    { id: 'roulette', name: 'Roulette', count: 42, iconData: null },
    { id: 'andar-bahar', name: 'Andar Bahar', count: 18, iconData: 'data:image/png;base64,BBBB' },
  ]);

  // See All: `expanded` is the component's first useState.
  lobby.states[0] = 'roulette';
  const expanded = lobby.render();
  assert.match(expanded, /aria-expanded="true" aria-controls="cat-body-roulette">Show less<\/button>/);
  assert.doesNotMatch(expanded, /aria-controls="slider-roulette"/);
  assert.match(expanded, /<div id="cat-body-roulette"><div class="nova-lobby-grid">/);
  assert.match(expanded, /data-infinite-sentinel/);
  assert.match(expanded, /<div class="nova-lobby-foot"><button type="button" class="nova-lobby-btn">Show less<\/button>/);
  assert.match(expanded, /<div id="slider-andar-bahar"/);
  lobby.states[0] = 'andar-bahar';
  assert.match(lobby.render(), /<div id="cat-body-andar-bahar"><div class="nova-lobby-grid is-poster">/, 'See All keeps the row\'s card shape');
});

test('slots categories typed featured/top render as ordinary rows', async () => {
  const api = {
    getCasinoCategories: async () => ({ data: [{ name: 'Popular', type: 'top', order: 1 }, { name: 'Jackpots', type: 'featured', order: 2 }] }),
    getCasinoGames: async ({ category }) => ({ data: [game(`${category} Reels`, { category: 'slots' })], meta: { total: 9, page: 1 } }),
    getCasinoSummary: async () => ({ data: [] }),
  };
  const lobby = harness('src/components/casino/CategorySections.tsx', { slotsOnly: true }, { api });
  lobby.render();
  lobby.runEffects();
  await flush();
  const html = lobby.render();
  assert.match(html, /id="cat-popular"[\s\S]*data-game="Popular Reels"/);
  assert.match(html, /id="cat-jackpots"[\s\S]*data-game="Jackpots Reels"/);
});

test('rows report a load failure with Retry, and an empty provider filter with Clear providers', async () => {
  const failed = harness('src/components/casino/CategorySections.tsx', {}, {
    api: { getCasinoCategories: async () => { throw new Error('offline'); }, getCasinoGames: async () => ({ data: [] }), getCasinoSummary: async () => ({ data: [] }) },
  });
  failed.render();
  failed.runEffects();
  await flush();
  const error = failed.render();
  assert.match(error, /class="nova-lobby-panel is-error" role="alert"><strong>Games could not be loaded\.<\/strong>/);
  assert.match(error, /class="nova-lobby-btn is-primary">Try again<\/button>/);

  const filtered = harness('src/components/casino/CategorySections.tsx', { providers: ['Evolution'], onClearProviders() {} }, {
    api: { getCasinoCategories: async () => ({ data: [] }), getCasinoGames: async () => ({ data: [] }), getCasinoSummary: async () => ({ data: [] }) },
  });
  filtered.render();
  filtered.runEffects();
  await flush();
  const empty = filtered.render();
  assert.match(empty, /<strong>No games from these providers<\/strong>/);
  assert.match(empty, /class="nova-lobby-btn">Clear providers<\/button>/);
});

test('toolbar: tabs from the rendered rows with All, search, provider count and chips', async () => {
  const api = {
    getCasinoCategories: async () => ({ data: [{ name: 'Roulette', iconData: 'ICON' }, { name: 'Dropped' }] }),
    getCasinoProviders: async () => ({ data: [{ name: 'Evolution', slug: 'evolution' }] }),
    getCasinoGames: async () => ({ data: [], meta: { total: 0 } }),
  };
  const stubs = {
    [file('src/components/casino/LobbyTabs.tsx')]: marker('tabs'),
    [file('src/components/casino/ProviderFilterDrawer.tsx')]: marker('drawer'),
  };
  const props = { selectedProviders: ['Evolution', 'Ezugi'], onProvidersChange() {}, rowCategories: [{ id: 'roulette', name: 'Roulette', count: 42, iconData: null }], totalCount: 248 };
  const search = harness('src/components/casino/CasinoSearch.tsx', props, { api, stubs });
  search.render();
  search.runEffects();
  await flush();
  const html = search.render();
  const tabProps = JSON.parse(html.match(/data-stub="tabs" data-props="([^"]*)"/)[1].replace(/&quot;/g, '"'));
  assert.deepEqual(tabProps.tabs, [
    { id: 'all', name: 'All', count: 248, iconData: null },
    { id: 'roulette', name: 'Roulette', count: 42, iconData: 'ICON' },
  ]);
  assert.equal(tabProps.active, 'all');
  assert.match(html, /<div class="nova-lobby-toolbar"><div class="nova-lobby-search">/);
  assert.match(html, /placeholder="Search games or providers…" aria-label="Search"/);
  assert.match(html, /class="nova-lobby-providers-btn"[^>]*>.*?<span class="nova-lobby-providers-label">Providers<\/span><b>2<\/b><\/button>/);
  assert.match(html, /<div class="nova-lobby-chips"><span>Showing games from<\/span><span class="nova-lobby-chip">Evolution<\/span><span class="nova-lobby-chip">Ezugi<\/span><button type="button">Clear<\/button>/);
  assert.doesNotMatch(html, /Search results/);
});

// Owner 2026-11-01: on refresh the strip must not jump. It is placeholders until every row and the lobby
// total have loaded, then every tab and count at once.
test('category strip: placeholders until the rows and the total have both loaded', async () => {
  const api = {
    getCasinoCategories: async () => ({ data: [{ name: 'Roulette' }, { name: 'Featured Games' }] }),
    getCasinoProviders: async () => ({ data: [] }),
    getCasinoGames: async () => ({ data: [], meta: { total: 0 } }),
  };
  const stubs = { [file('src/components/casino/LobbyTabs.tsx')]: marker('tabs'), [file('src/components/casino/ProviderFilterDrawer.tsx')]: marker('drawer') };
  const rows = [{ id: 'roulette', name: 'Roulette', count: 42, iconData: null }];
  const stripFor = async props => {
    const search = harness('src/components/casino/CasinoSearch.tsx', props, { api, stubs });
    search.render();
    search.runEffects();
    await flush();
    return JSON.parse(search.render().match(/data-stub="tabs" data-props="([^"]*)"/)[1].replace(/&quot;/g, '"'));
  };
  assert.equal((await stripFor({ rowCategories: null, totalCount: 248 })).loading, true, 'rows still loading');
  assert.equal((await stripFor({ rowCategories: rows, totalCount: undefined })).loading, true, 'total still loading');
  const failedTotal = await stripFor({ rowCategories: rows, totalCount: null });
  assert.equal(failedTotal.loading, false, 'a total that could not be read does not hold the strip');
  assert.deepEqual(failedTotal.tabs[0], { id: 'all', name: 'All', count: null, iconData: null });

  const tabs = [{ id: 'all', name: 'All', count: 248, iconData: null }, { id: 'roulette', name: 'Roulette', count: 42, iconData: null }];
  const loading = harness('src/components/casino/LobbyTabs.tsx', { tabs, active: 'all', onSelect() {}, label: 'Game categories', loading: true }).render();
  assert.equal(loading.match(/<span class="nova-lobby-tab-skeleton" aria-hidden="true"><\/span>/g)?.length, 7);
  assert.doesNotMatch(loading, /<button type="button" data-tab=/, 'no real tab shows before everything has loaded');
  assert.match(loading, /role="group" aria-label="Game categories" aria-busy="true"/);
  const loaded = harness('src/components/casino/LobbyTabs.tsx', { tabs, active: 'all', onSelect() {}, label: 'Game categories' }).render();
  assert.doesNotMatch(loaded, /nova-lobby-tab-skeleton|aria-busy/);
  assert.match(loaded, /<span>Roulette<\/span><small>42<\/small>/);
});

test('rows tell the strip nothing while they load, and every row with its count once all have loaded', async () => {
  const reported = [];
  const pending = [];
  const api = {
    getCasinoCategories: async () => ({ data: [{ name: 'Roulette' }, { name: 'Featured Games' }, { name: 'Baccarat', iconData: 'ICON' }] }),
    getCasinoGames: ({ category }) => new Promise(resolve => pending.push(() => resolve({ data: [game(`${category} One`)], meta: { total: category.length, page: 1 } }))),
    getCasinoSummary: async () => ({ data: [] }),
  };
  const lobby = harness('src/components/casino/CategorySections.tsx', { onCategoriesChange: rows => reported.push(rows) }, { api });
  const plain = value => JSON.parse(JSON.stringify(value));
  lobby.render();
  lobby.runEffects();
  await flush();
  // The harness re-runs every effect on each pass (no dependency tracking), so each pass also restarts the load.
  lobby.render();
  lobby.runEffects();
  assert.equal(reported.at(-1), null, 'categories known, games not: still loading');

  pending.shift()();
  await flush();
  assert.match(lobby.render(), /id="cat-featured-games"/, 'the first row renders as soon as it arrives');
  lobby.runEffects();
  assert.equal(reported.at(-1), null, 'one arrived row does not put a one-tab strip up');

  while (pending.length) { pending.shift()(); await flush(); await flush(); }
  lobby.render();
  lobby.runEffects();
  assert.deepEqual(plain(reported.at(-1)), [
    { id: 'featured-games', name: 'Featured Games', count: 14, iconData: null },
    { id: 'roulette', name: 'Roulette', count: 8, iconData: null },
    { id: 'baccarat', name: 'Baccarat', count: 8, iconData: 'ICON' },
  ]);
});

test('search results: labelled panel with total, tile grid and View more', async () => {
  const api = {
    getCasinoCategories: async () => ({ data: [] }),
    getCasinoProviders: async () => ({ data: [] }),
    getCasinoGames: async params => (params.search === 'roul' ? { data: [game('Speed Roulette'), game('Auto Roulette')], meta: { total: 30 } } : { data: [] }),
  };
  const stubs = { [file('src/components/casino/LobbyTabs.tsx')]: marker('tabs') };
  const search = harness('src/components/casino/CasinoSearch.tsx', { slotsOnly: false }, { api, stubs, search: '?q=roul', immediateTimers: true });
  search.render();
  search.runEffects(); // reads ?q= into the query
  search.render();
  search.runEffects(); // searches
  await flush();
  const html = search.render();
  assert.match(html, /<section class="nova-lobby-section" aria-labelledby="nova-lobby-search-title">/);
  assert.match(html, /<h2 id="nova-lobby-search-title">Search results<\/h2><span class="nova-ex-section-count">30<\/span>/);
  assert.match(html, /<div class="nova-lobby-grid"><div class="nova-lobby-tile" style="[^"]*"><div data-game="Speed Roulette">/);
  assert.match(html, /data-game="Auto Roulette"/);
  assert.match(html, /class="nova-lobby-btn is-primary">View more results<small>28<\/small><\/button>/);
});

test('signed-in players get Recently played and Favourites rows; guests get nothing', async () => {
  const api = {
    getLikedCasinoGames: async () => ({ data: [game('Speed Roulette')] }),
    getRecentCasinoGames: async () => ({ data: [game('Andar Bahar'), game('Speed Roulette')] }),
  };
  const stubsFor = isAuthenticated => ({
    [file('src/lib/auth.tsx')]: { useAuth: () => ({ isAuthenticated, openAuthModal() {} }) },
    [file('src/lib/walletUtils.ts')]: { getSelectedWallet: () => 'balance' },
    [file('src/lib/notify.ts')]: { notify: { success() {}, error() {}, message() {} } },
  });
  const signedIn = harness('src/components/casino/UserGamesSection.tsx', {}, { api, stubs: stubsFor(true) });
  signedIn.render();
  signedIn.runEffects();
  await flush();
  const html = signedIn.render();
  assert.match(html, /<h2 id="nova-lobby-user-recent-title">Recently played<\/h2><span class="nova-ex-section-count">2<\/span>/);
  assert.match(html, /<h2 id="nova-lobby-user-liked-title">Favourites<\/h2><span class="nova-ex-section-count">1<\/span>/);
  assert.match(html, /<div id="nova-lobby-user-recent" class="nova-ex-strip-track nova-lobby-track">/);
  assert.match(html, /<div class="nova-lobby-tile" style="[^"]*"><div data-game="Andar Bahar">/);
  assert.doesNotMatch(html, /Your Games|Recent<\/span>|Liked<\/span>/);

  assert.equal(harness('src/components/casino/UserGamesSection.tsx', {}, { api, stubs: stubsFor(false) }).render(), '');
});

test('pages: lobby layout and stylesheets, no banner, a hidden page title; neutral controls stay off text-white', () => {
  for (const [page, key] of [['src/pages/Casino.tsx', 'nav.liveCasino'], ['src/pages/Slots.tsx', 'nav.slots']]) {
    const source = fs.readFileSync(file(page), 'utf8');
    assert.match(source, /className="nova-ex-grid nova-lobby"/, page);
    assert.match(source, /nova-exchange-home\.css/, page);
    assert.match(source, /casino-lobby\.css/, page);
    assert.match(source, new RegExp(`<h1 className="nova-lobby-sr-only">\\{t\\("${key.replace('.', '\\.')}"\\)\\}</h1>`), page);
    assert.doesNotMatch(source, /LobbyHeader|nova-lobby-hero/, page);
  }
  assert.match(fs.readFileSync(file('src/pages/Casino.tsx'), 'utf8'), /<LoungeFeature kind="live" providers=\{providers\} \/>/);
  assert.match(fs.readFileSync(file('src/pages/Slots.tsx'), 'utf8'), /<LoungeFeature kind="slots" providers=\{providers\} \/>/);
  for (const component of ['CasinoSearch', 'CategorySections', 'CategorySlider', 'CategoryHeaderControls', 'UserGamesSection', 'LobbyTabs', 'LobbyTile', 'LobbyRail', 'LoungeFeature', 'CategoryGlyph']) {
    assert.doesNotMatch(fs.readFileSync(file(`src/components/casino/${component}.tsx`), 'utf8'), /text-white/, component);
  }
});

// ------------------------------------------------------------------ Featured Lounge (owner 2026-12-05, mockup C)
const plain = value => JSON.parse(JSON.stringify(value));

test('row shapes: Indian card games are posters, crash/instant/show/jackpot rows wide, the rest the 3:2 tile', () => {
  const { rowShape, glyphKey } = loader()('src/components/casino/lobbyModel.ts');
  for (const name of ['Indian Games', 'Live Teen Patti', 'Andar Bahar', 'Dragon Tiger', 'Poker', '32 Cards']) assert.equal(rowShape(name), 'poster', name);
  for (const name of ['Crash Games', 'Instant Win', 'Live Game Shows', 'Jackpot Slots', 'Megaways Slots', 'Aviator']) assert.equal(rowShape(name), 'wide', name);
  for (const name of ['Live Roulette', 'Live Blackjack', 'Video Slots', 'Featured Games', 'Top Casino', 'Table Games']) assert.equal(rowShape(name), 'classic', name);
  assert.equal(glyphKey('Live Roulette'), 'roulette');
  assert.equal(glyphKey('Live Teen Patti'), 'cards');
  assert.equal(glyphKey('Crash Games'), 'crash');
  assert.equal(glyphKey('Video Slots'), 'slots');
  assert.equal(glyphKey('Something else'), 'game');
});

test('poster and wide rows run one line of their own cards; classic rows keep two lines', () => {
  const games = count => Array.from({ length: count }, (_, index) => ({ title: `Game ${index + 1}`, provider: 'Studio', gameId: `g${index + 1}`, imageUrl: `/g${index + 1}.png` }));
  const render = shape => harness('src/components/casino/CategorySlider.tsx', { items: games(12), catId: 'row', shape }).render();
  assert.match(render('poster'), /<div id="slider-row" class="nova-ex-strip-track nova-lobby-track is-poster">/);
  assert.match(render('wide'), /<div id="slider-row" class="nova-ex-strip-track nova-lobby-track is-wide">/);
  assert.match(render(undefined), /<div id="slider-row" class="nova-ex-strip-track nova-lobby-track is-two-row">/);
  // The tile hands its art to the stylesheet for the blurred frame.
  assert.match(render('poster'), /<div class="nova-lobby-tile" style="--lobby-play-label:&quot;Play Now&quot;;--lobby-art:url\(&quot;\/g1\.png&quot;\)">/);
  const css = fs.readFileSync(file('src/components/casino/casino-lobby.css'), 'utf8');
  assert.match(css, /:is\(\.nova-lobby-track, \.nova-lobby-grid\):is\(\.is-poster, \.is-wide\) > \.nova-lobby-tile::before \{[^}]*background: var\(--lobby-art, none\) center \/ cover no-repeat;[^}]*filter: blur/);
  assert.match(css, /\.nova-lobby \.is-poster \.nova-game-art img \{ object-fit: contain;/, 'posters never crop the 3:2 art');
});

test('category rail: All first, the categories with their icon or a glyph, the active one marked, Providers with its count', () => {
  const tabs = [
    { id: 'all', name: 'All', count: 248, iconData: null },
    { id: 'live-roulette', name: 'Live Roulette', count: 42, iconData: null },
    { id: 'indian-games', name: 'Indian Games', count: null, iconData: 'AAAA' },
  ];
  const props = { tabs, active: 'live-roulette', onSelect() {}, label: 'Game categories', providersLabel: 'Providers', providerCount: 2, providersOpen: false, onProviders() {} };
  const html = harness('src/components/casino/LobbyRail.tsx', props).render();
  assert.match(html, /^<nav class="nova-lobby-rail" aria-label="Game categories">/);
  assert.match(html, /<button type="button" data-tab="all" aria-pressed="false" title="All · 248">/);
  assert.match(html, /<button type="button" data-tab="live-roulette" class="active" aria-pressed="true" title="Live Roulette · 42"><span class="nova-lobby-rail-icon" aria-hidden="true"><svg/);
  assert.match(html, /data-tab="indian-games"[^>]*title="Indian Games"><span class="nova-lobby-rail-icon" aria-hidden="true"><img src="data:image\/png;base64,AAAA"/);
  assert.match(html, /<span class="nova-lobby-rail-name">Indian Games<\/span>/);
  assert.match(html, /<button type="button" class="nova-lobby-rail-providers" aria-haspopup="dialog" aria-expanded="false">.*<span class="nova-lobby-rail-name">Providers<\/span><b>2<\/b><\/button><\/nav>$/);

  const loading = harness('src/components/casino/LobbyRail.tsx', { ...props, loading: true, onProviders: undefined }).render();
  assert.equal(loading.match(/<span class="nova-lobby-rail-skeleton" aria-hidden="true"><\/span>/g)?.length, 7);
  assert.match(loading, /aria-busy="true"/);
  assert.doesNotMatch(loading, /data-tab=|nova-lobby-rail-providers/);
});

test('the rail fills the shell column on the lobbies (desktop); phones keep the strip', () => {
  const layout = fs.readFileSync(file('src/layouts/MainLayout.tsx'), 'utf8');
  assert.match(layout, /const isLobbyPage = pathname === "\/casino" \|\| pathname === "\/slots";/);
  assert.match(layout, /\{isLobbyPage \? <div id=\{LOBBY_RAIL_SLOT_ID\} className="nova-lobby-sidebar" \/> : sportsEnabled \? <Sidebar \/> : null\}/);
  const search = fs.readFileSync(file('src/components/casino/CasinoSearch.tsx'), 'utf8');
  assert.match(search, /setRailTarget\(document\.getElementById\(LOBBY_RAIL_SLOT_ID\)\)/);
  assert.match(search, /\{railTarget && createPortal\(\s*<LobbyRail/);
  const trader = fs.readFileSync(file('src/styles/trader.css'), 'utf8');
  assert.match(trader, /html \.nova-shell-matchbook\.nova-shell-lobby \{ grid-template-columns: 88px minmax\(0, 1fr\); \}/);
  assert.match(trader, /@media \(max-width: 800px\) \{\s*html \.nova-shell-matchbook > \.nova-lobby-sidebar \{ display: none; \}/);
  const css = fs.readFileSync(file('src/components/casino/casino-lobby.css'), 'utf8');
  assert.match(css, /@media \(min-width: 801px\) \{[^}]*\.nova-lobby \.nova-lobby-tabs \{ display: none; \}/);
});

test('the top band: live tables with a Live badge and Join table, popular slots with Play Now, nothing when empty', async () => {
  const stubs = {
    [file('src/lib/auth.tsx')]: { useAuth: () => ({ isAuthenticated: true, openAuthModal() {} }) },
    [file('src/lib/walletUtils.ts')]: { getSelectedWallet: () => 'balance' },
  };
  const calls = [];
  const api = { getCasinoGames: async params => { calls.push(params); return { data: [game('Speed Roulette'), game('Andar Bahar')], meta: { total: 2 } }; } };
  const live = harness('src/components/casino/LoungeFeature.tsx', { kind: 'live', providers: ['Ezugi'] }, { api, stubs });
  const loading = live.render();
  assert.match(loading, /<section class="nova-lounge-feature" aria-labelledby="nova-lounge-feature-title" aria-busy="true">/);
  assert.equal(loading.match(/<span class="nova-lounge-card is-skeleton" aria-hidden="true"><\/span>/g)?.length, 3, 'the band holds its height while it loads');
  live.runEffects();
  await flush();
  const html = live.render();
  assert.deepEqual(plain(calls[0]), { liveOnly: true, page: 1, limit: 6, providers: ['Ezugi'] }, 'live tables only, never the Casino tab');
  assert.match(html, /<span class="nova-lounge-live" aria-hidden="true">Live<\/span><h2 id="nova-lounge-feature-title">Live tables<\/h2>/);
  assert.match(html, /<article class="nova-lounge-card" style="--lounge-art:url\(&quot;\/Speed Roulette\.webp&quot;\)"><div class="nova-lounge-card-art" aria-hidden="true"><img src="\/Speed Roulette\.webp"/);
  assert.match(html, /<div class="nova-lounge-card-copy"><strong>Speed Roulette<\/strong><span>Evolution<\/span><\/div>/);
  assert.match(html, /<button type="button" class="nova-lobby-btn is-primary nova-lounge-card-cta" aria-label="Join table: Speed Roulette">Join table<\/button>/);
  assert.doesNotMatch(html, /aria-busy/);

  const slots = harness('src/components/casino/LoungeFeature.tsx', { kind: 'slots' }, { api, stubs });
  slots.render();
  slots.runEffects();
  await flush();
  const slotsHtml = slots.render();
  assert.deepEqual(plain(calls[1]), { slots: true, page: 1, limit: 6 });
  assert.match(slotsHtml, /<header class="nova-lounge-feature-head"><h2 id="nova-lounge-feature-title">Popular slots<\/h2><\/header>/);
  assert.match(slotsHtml, /aria-label="Play Now: Andar Bahar">Play Now<\/button>/);
  assert.doesNotMatch(slotsHtml, /nova-lounge-live/);

  const empty = harness('src/components/casino/LoungeFeature.tsx', { kind: 'live' }, { api: { getCasinoGames: async () => ({ data: [] }) }, stubs });
  empty.render();
  empty.runEffects();
  await flush();
  assert.equal(empty.render(), '', 'no live tables, no band');
  const failed = harness('src/components/casino/LoungeFeature.tsx', { kind: 'live' }, { api: { getCasinoGames: async () => { throw new Error('offline'); } }, stubs });
  failed.render();
  failed.runEffects();
  await flush();
  assert.equal(failed.render(), '', 'a failed read leaves the band out; the rows below report errors');
});

// Owner 2026-12-19: the drawer offers only providers with a game on the page, so it asks for its own lobby's:
// the Live Casino lobby with the Casino tab (as its games), the Slots lobby its slots.
test('provider drawer: asks for the providers of its own lobby', async () => {
  const asked = [];
  const api = {
    getCasinoCategories: async () => ({ data: [] }),
    getCasinoProviders: async params => { asked.push(params); return { data: [] }; },
    getCasinoGames: async () => ({ data: [], meta: { total: 0 } }),
  };
  const stubs = { [file('src/components/casino/LobbyTabs.tsx')]: marker('tabs'), [file('src/components/casino/ProviderFilterDrawer.tsx')]: marker('drawer') };
  for (const slotsOnly of [false, true]) {
    const search = harness('src/components/casino/CasinoSearch.tsx', { slotsOnly, onProvidersChange() {} }, { api, stubs });
    search.render();
    search.runEffects();
    await flush();
  }
  assert.deepEqual(JSON.parse(JSON.stringify(asked)), [{ liveOnly: true, includeCasinoTab: true }, { slotsOnly: true }]);
});
