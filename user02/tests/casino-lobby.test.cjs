// The Casino / Slots lobby, "D · Tabs + Grid" (owner 2026-12-28): the title row with search, category line tabs
// (All, the admin's categories, then Recently played and Liked), the provider pills, one game grid with Load more,
// and the lobby states. Components and hooks run in the source VM (tests/load-source.cjs) with React's hooks shimmed
// by hand: state and refs survive re-renders, effects run on demand (runEffects), and nothing re-renders by itself.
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
const plain = value => JSON.parse(JSON.stringify(value));

/**
 * Loads `relative` in the source VM and renders `pick(module)` with `props` (mutable: change a field, then render).
 * `auth` is what useAuth() returns; `navigate` records every navigate call and moves `location` like the router.
 */
function harness(relative, props, { api = {}, stubs = {}, search = '', immediateTimers = false, auth = { isAuthenticated: false, openAuthModal() {} }, pick = module => module.default, pathname = '/casino', document = { getElementById: () => null } } = {}) {
  const slots = [];
  let effects = [];
  let cursor = 0;
  const hooks = {
    ...React,
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
      return [slots[index], value => { slots[index] = typeof value === 'function' ? value(slots[index]) : value; }];
    },
    useEffect(callback) { effects.push(callback); },
    useRef(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { current: initial };
      return slots[index];
    },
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
  const location = { pathname, search };
  const navigations = [];
  const navigate = (to, options) => {
    navigations.push([plain(to), plain(options ?? {})]);
    if (typeof to === 'object') { location.pathname = to.pathname ?? location.pathname; location.search = to.search ?? ''; }
  };
  const load = loader({
    react: hooks,
    'react-i18next': { useTranslation: () => ({ t }) },
    'react-router-dom': { useLocation: () => ({ ...location }), useNavigate: () => navigate },
    [file('src/lib/api/user.ts')]: api,
    [file('src/lib/auth.tsx')]: { useAuth: () => auth },
    [file('src/components/casino/CasinoCard.tsx')]: { __esModule: true, default: ({ item }) => React.createElement('div', { 'data-game': item.title }) },
    ...stubs,
  }, {
    window,
    document,
    IntersectionObserver: class { observe() {} disconnect() {} },
    CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options?.detail; } },
    URLSearchParams,
    setTimeout: immediateTimers ? callback => { callback(); return 0; } : setTimeout,
    clearTimeout,
    requestAnimationFrame(callback) { callback(); return 1; },
    cancelAnimationFrame() {},
  });
  const module = load(relative);
  const Component = pick(module);
  const render = () => { cursor = 0; effects = []; return renderToStaticMarkup(React.createElement(() => Component(props))); };
  const runEffects = () => effects.map(effect => effect()).filter(Boolean);
  // The top-level element tree (child components not run), for calling a handler such as onClick without a DOM.
  const tree = () => { cursor = 0; effects = []; return Component(props); };
  return { render, runEffects, tree, window, location, navigations, module };
}

/** Drives a hook: renders a component that keeps the hook's latest result in `result()`. */
function hookHarness(relative, hookName, args, options = {}) {
  let latest;
  const props = { args };
  const h = harness(relative, props, { ...options, pick: module => p => { latest = module[hookName](...p.args); return null; } });
  return { ...h, props, result: () => latest };
}

const game = (title, extra = {}) => ({ id: title, gameId: title.toLowerCase().replace(/\s+/g, '-'), title, provider: 'Evolution', imageUrl: `/${title}.webp`, category: 'live', ...extra });
const model = () => loader()('src/components/casino/lobbyGrid.ts');

// ------------------------------------------------------------------ the model (lobbyGrid.ts)

test('model: slugs, reserved tabs and page size', () => {
  const m = model();
  assert.equal(m.tabSlug(' Top  Casino '), 'top-casino');
  assert.equal(m.PAGE_SIZE, 24);
  assert.equal(m.ALL_TAB, 'all');
  assert.equal(m.RECENT_TAB, 'recent');
  assert.equal(m.LIKED_TAB, 'liked');
});

test('model: Casino asks with the Casino tab, Slots with slots, never sort', () => {
  const m = model();
  const results = [
    m.gamesArgs('live', 'Roulette', 2, ['Evolution']),
    m.gamesArgs('slots', null, 1, []),
    m.categoriesArgs('slots'),
    m.categoriesArgs('live'),
    m.providersArgs('slots'),
    m.providersArgs('live'),
  ];
  // liveFirst (owner 2026-12-28): in every Casino category the live tables come first, then the table games.
  assert.deepEqual(plain(results[0]), { liveOnly: true, includeCasinoTab: true, liveFirst: true, category: 'Roulette', page: 2, limit: 24, providers: ['Evolution'] });
  assert.deepEqual(plain(results[1]), { slots: true, page: 1, limit: 24 });
  assert.deepEqual(plain(results[2]), { slotsOnly: true });
  assert.deepEqual(plain(results[3]), { liveOnly: true, includeCasinoTab: true });
  assert.deepEqual(plain(results[4]), { slotsOnly: true });
  assert.deepEqual(plain(results[5]), { liveOnly: true, includeCasinoTab: true });
  for (const result of results) assert.equal('sort' in result, false);
});

test('model: category order and duplicates', () => {
  const m = model();
  assert.deepEqual(plain(m.orderCategoryNames('live', ['Roulette', { name: 'Top Casino' }, 'slots', { name: 'Featured' }, 'top casino', ''])), ['Featured', 'Top Casino', 'Roulette']);
  assert.deepEqual(plain(m.orderCategoryNames('slots', [{ name: 'B', order: 2 }, { name: 'A', order: 1 }, { name: 'Top Slots', order: null }])), ['A', 'B', 'Top Slots']);
  assert.deepEqual(plain(m.orderCategoryNames('live', [{ name: 'SLOTS' }, null, { name: '  ' }])), [], 'slots in any case, null and blanks go');
});

test('model: game mapping, more pages, lobby filter, tab pick', () => {
  const m = model();
  assert.deepEqual(plain(m.mapLobbyGame({ id: 7, title: 'X', provider_name: 'P', thumbnail: '/x.webp' })), { title: 'X', provider: 'P', imageUrl: '/x.webp', gameId: '7', category: '' });
  assert.equal(m.mapLobbyGame({ title: 'no id' }), null);
  assert.equal(m.mapLobbyGame(null), null);
  assert.equal(m.hasMorePages({ total: 30 }, 24), true);
  assert.equal(m.hasMorePages({ total: 24 }, 24), false);
  assert.equal(m.hasMorePages({ hasMore: true }, 99), true);
  assert.equal(m.hasMorePages(undefined, 0), false);
  const games = [{ title: 'S', provider: 'P', category: 'slots' }, { title: 'L', provider: 'P', category: 'live' }, { title: 'N', provider: 'P' }];
  assert.deepEqual(plain(m.forLobby(games, 'slots')).map(g => g.title), ['S']);
  assert.deepEqual(plain(m.forLobby(games, 'live')).map(g => g.title), ['L', 'N']);
  const tabs = [{ slug: 'all', name: 'All', kind: 'all' }, { slug: 'roulette', name: 'Roulette', kind: 'category' }];
  assert.equal(m.pickTab(tabs, 'nope'), 'all');
  assert.equal(m.pickTab(tabs, null), 'all');
  assert.equal(m.pickTab(tabs, 'roulette'), 'roulette');
});

// ------------------------------------------------------------------ kept parts

test('lobby tile wraps the shared CasinoCard and hands the hover label to the stylesheet', () => {
  const item = { title: 'Speed Roulette', provider: 'Evolution', gameId: 'speed' };
  const html = harness('src/components/casino/LobbyTile.tsx', { item }).render();
  assert.equal(html, '<div class="nova-lobby-tile" style="--lobby-play-label:&quot;Play Now&quot;"><div data-game="Speed Roulette"></div></div>');
  const css = fs.readFileSync(file('src/components/casino/casino-lobby.css'), 'utf8');
  assert.match(css, /\.nova-lobby \.nova-game-art::after \{\s*content: var\(--lobby-play-label, "Play Now"\);/);
  assert.match(css, /\.nova-lobby \.nova-game-card:hover \.nova-game-art::after,\s*\.nova-lobby \.nova-game-art:focus-visible::after \{ opacity: 1;/);
});

test('api: the Casino tab argument is sent only when asked, so Slots keeps working against any backend', () => {
  const apiSource = fs.readFileSync(file('src/lib/api/user.ts'), 'utf8');
  assert.match(apiSource, /const casinoTab = params\?\.includeCasinoTab === true/);
  assert.match(apiSource, /casinoTab \? \{ liveOnly: params\?\.liveOnly, slotsOnly: params\?\.slotsOnly, includeCasinoTab: true \} : \{ liveOnly: params\?\.liveOnly, slotsOnly: params\?\.slotsOnly \}/);
});

// ------------------------------------------------------------------ data hooks

const CATALOGUE = 'src/components/casino/useLobbyCatalogue.ts';
const titles = items => plain((items || []).map(item => item.title));
const pageOf = (prefix, count, start = 0) => Array.from({ length: count }, (_, index) => game(`${prefix} ${start + index + 1}`));
const deferred = () => { const pending = []; return { pending, call: args => new Promise((resolve, reject) => pending.push({ args: plain(args), resolve, reject })) }; };
async function mount(h) { h.render(); h.runEffects(); await flush(); h.render(); return h.result(); }

test('model: a category whose slug is a reserved tab is no tab', () => {
  assert.deepEqual(plain(model().orderCategoryNames('live', ['All', 'Recent', 'liked', 'Roulette'])), ['Roulette']);
});

test('catalogue: All and categories with games, Casino args everywhere, an empty category is no tab', async () => {
  const calls = [];
  const api = {
    getCasinoCategories: async args => { calls.push(['categories', plain(args)]); return { data: [{ name: 'Live Roulette' }, { name: 'Crash Games' }, { name: 'Indian Games' }] }; },
    getCasinoGames: async args => {
      calls.push(['games', plain(args)]);
      return args.category === 'Indian Games' ? { data: [], meta: { total: 0 } } : { data: [game(`${args.category ?? 'All'} pick`)], meta: { total: 1 } };
    },
  };
  const result = await mount(hookHarness(CATALOGUE, 'useLobbyCatalogue', ['live', [], null], { api }));
  assert.equal(result.status, 'ready');
  assert.equal(result.tabsReady, true);
  assert.deepEqual(plain(result.tabs.map(tab => tab.slug)), ['all', 'live-roulette', 'crash-games']);
  assert.deepEqual(plain(result.tabs.map(tab => tab.kind)), ['all', 'category', 'category']);
  assert.deepEqual(titles(result.shelves.all.items), ['All pick']);
  assert.deepEqual(titles(result.shelves['crash-games'].items), ['Crash Games pick']);
  assert.deepEqual(calls.filter(([kind]) => kind === 'categories').map(([, args]) => args), [{ liveOnly: true, includeCasinoTab: true }]);
  const games = calls.filter(([kind]) => kind === 'games');
  assert.equal(games.length, 4, 'All plus three first pages');
  for (const [, args] of games) {
    assert.equal(args.liveOnly, true);
    assert.equal(args.includeCasinoTab, true);
    assert.equal(args.limit, 24);
    assert.equal(args.page, 1);
  }
});

test('catalogue: keepSlug keeps an emptied tab', async () => {
  const api = {
    getCasinoCategories: async () => ({ data: [{ name: 'Live Roulette' }, { name: 'Indian Games' }] }),
    getCasinoGames: async args => (args.category === 'Indian Games' ? { data: [], meta: { total: 0 } } : { data: [game('pick')], meta: { total: 1 } }),
  };
  const result = await mount(hookHarness(CATALOGUE, 'useLobbyCatalogue', ['live', ['Ezugi'], 'indian-games'], { api }));
  assert.deepEqual(plain(result.tabs.map(tab => tab.slug)), ['all', 'live-roulette', 'indian-games']);
  assert.deepEqual(plain(result.shelves['indian-games'].items), []);
});

test('catalogue: sections are the answered categories with games from the top, so a late answer never pushes a row down', async () => {
  const pages = deferred();
  const api = {
    getCasinoCategories: async () => ({ data: [{ name: 'Roulette' }, { name: 'Baccarat' }, { name: 'Teen Patti' }, { name: 'Andar Bahar' }, { name: 'Blackjack' }] }),
    getCasinoGames: args => (args.category == null ? Promise.resolve({ data: [game('All')], meta: { total: 1 } }) : pages.call(args)),
  };
  const h = hookHarness(CATALOGUE, 'useLobbyCatalogue', ['live', [], null], { api });
  await mount(h);
  const answer = async (category, data) => {
    const page = pages.pending.find(entry => entry.args.category === category);
    assert.ok(page, `${category} was asked`);
    if (data) page.resolve({ data, meta: { total: data.length } }); else page.reject(new Error('down'));
    await flush(); await flush();
    h.render();
  };
  const slugs = () => plain(h.result().sections.map(section => section.slug));
  assert.deepEqual(slugs(), []);
  await answer('Baccarat', [game('B')]);
  assert.deepEqual(slugs(), [], 'Baccarat waits under Roulette, which has not answered');
  await answer('Roulette', [game('R')]);
  assert.deepEqual(slugs(), ['roulette', 'baccarat']);
  await answer('Teen Patti', []);
  assert.deepEqual(slugs(), ['roulette', 'baccarat'], 'an empty category is no section');
  await answer('Andar Bahar', null);
  assert.deepEqual(slugs(), ['roulette', 'baccarat'], 'a failed read holds the rows under it until every category has answered');
  await answer('Blackjack', [game('J')]);
  assert.equal(h.result().tabsReady, true);
  assert.deepEqual(slugs(), ['roulette', 'baccarat', 'blackjack']);
  assert.deepEqual(plain(h.result().sections.map(section => [section.name, section.kind])), [['Roulette', 'category'], ['Baccarat', 'category'], ['Blackjack', 'category']]);
});

test('catalogue: an emptied keepSlug tab is no section', async () => {
  const api = {
    getCasinoCategories: async () => ({ data: [{ name: 'Live Roulette' }, { name: 'Indian Games' }] }),
    getCasinoGames: async args => (args.category === 'Indian Games' ? { data: [], meta: { total: 0 } } : { data: [game('pick')], meta: { total: 1 } }),
  };
  const result = await mount(hookHarness(CATALOGUE, 'useLobbyCatalogue', ['live', ['Ezugi'], 'indian-games'], { api }));
  assert.deepEqual(plain(result.sections.map(section => section.slug)), ['live-roulette']);
});

test('catalogue: Load more asks page 2, appends, stops when nothing is left, and ignores a second click while loading', async () => {
  const calls = [];
  const api = {
    getCasinoCategories: async () => ({ data: [{ name: 'Live Roulette' }] }),
    getCasinoGames: async args => {
      calls.push(plain(args));
      if (args.category === 'Live Roulette') return { data: args.page === 1 ? pageOf('R', 24) : pageOf('R', 6, 24), meta: { total: 30 } };
      return { data: [game('x')], meta: { total: 1 } };
    },
  };
  const h = hookHarness(CATALOGUE, 'useLobbyCatalogue', ['live', [], null], { api });
  const first = await mount(h);
  assert.equal(first.shelves['live-roulette'].hasMore, true);
  assert.equal(first.shelves['live-roulette'].items.length, 24);
  first.loadMore('live-roulette');
  first.loadMore('live-roulette');
  h.render();
  assert.equal(h.result().shelves['live-roulette'].loadingMore, true);
  await flush();
  h.render();
  const pageTwo = calls.filter(args => args.page === 2);
  assert.equal(pageTwo.length, 1, 'one page-2 request');
  assert.deepEqual(pageTwo[0], { liveOnly: true, includeCasinoTab: true, liveFirst: true, category: 'Live Roulette', page: 2, limit: 24 });
  const after = h.result().shelves['live-roulette'];
  assert.equal(after.items.length, 30);
  assert.equal(after.items[24].title, 'R 25');
  assert.equal(after.hasMore, false);
  assert.equal(after.loadingMore, false);
  h.result().loadMore('live-roulette');
  await flush();
  assert.equal(calls.filter(args => args.page === 3).length, 0, 'nothing left: no page 3');
  assert.equal(first.shelves.all.hasMore, false);
});

test('catalogue: a page that lands after a provider change is dropped', async () => {
  const games = deferred();
  const api = { getCasinoCategories: async () => ({ data: [{ name: 'Roulette' }] }), getCasinoGames: games.call };
  const h = hookHarness(CATALOGUE, 'useLobbyCatalogue', ['live', [], null], { api });
  await mount(h);
  const old = games.pending.splice(0);
  assert.equal(old.length, 2, 'All and Roulette, old scope');
  h.props.args = ['live', ['Pragmatic'], null];
  h.render();
  assert.equal(h.result().status, 'loading', 'a new scope starts from loading');
  assert.deepEqual(plain(h.result().shelves), {});
  h.runEffects();
  await flush();
  const fresh = games.pending.splice(0);
  assert.equal(fresh.length, 2);
  for (const request of fresh) assert.deepEqual(request.args.providers, ['Pragmatic']);
  for (const request of fresh) request.resolve({ data: [game('New game')], meta: { total: 1 } });
  await flush();
  for (const request of old) request.resolve({ data: [game('Old game')], meta: { total: 1 } });
  await flush();
  h.render();
  const result = h.result();
  assert.deepEqual(titles(result.shelves.all.items), ['New game']);
  assert.deepEqual(titles(result.shelves.roulette.items), ['New game']);
  assert.equal(result.tabsReady, true);
});

test('catalogue: a Load more answer for one tab never reaches another tab', async () => {
  const pages = deferred();
  const api = {
    getCasinoCategories: async () => ({ data: [{ name: 'Roulette' }, { name: 'Baccarat' }] }),
    getCasinoGames: args => (args.page === 1 ? Promise.resolve({ data: pageOf(args.category ?? 'All', 24), meta: { total: 48 } }) : pages.call(args)),
  };
  const h = hookHarness(CATALOGUE, 'useLobbyCatalogue', ['live', [], null], { api });
  const result = await mount(h);
  result.loadMore('roulette');
  result.loadMore('baccarat');
  const [roulette, baccarat] = pages.pending;
  assert.equal(roulette.args.category, 'Roulette');
  baccarat.resolve({ data: pageOf('Baccarat', 24, 24), meta: { total: 48 } });
  await flush();
  roulette.resolve({ data: pageOf('Roulette', 24, 24), meta: { total: 48 } });
  await flush();
  h.render();
  const shelves = h.result().shelves;
  assert.ok(titles(shelves.roulette.items).every(title => title.startsWith('Roulette')));
  assert.ok(titles(shelves.baccarat.items).every(title => title.startsWith('Baccarat')));
  assert.equal(shelves.roulette.items.length, 48);
  assert.equal(shelves.all.items.length, 24, 'All untouched');
});

test('catalogue: a failed All page is no error while category rows are in', async () => {
  const api = {
    getCasinoCategories: async () => ({ data: [{ name: 'Roulette' }] }),
    getCasinoGames: async args => { if (args.category == null) throw new Error('down'); return { data: [game('pick')], meta: { total: 1 } }; },
  };
  const result = await mount(hookHarness(CATALOGUE, 'useLobbyCatalogue', ['slots', [], null], { api }));
  assert.equal(result.status, 'ready', 'the All page is only the fallback grid now');
  assert.deepEqual(plain(result.sections.map(section => section.slug)), ['roulette']);
  assert.deepEqual(titles(result.shelves.roulette.items), ['pick']);
});

test('catalogue: error when the All page fails and no category has games; retry reloads', async () => {
  let down = true;
  const api = {
    getCasinoCategories: async () => ({ data: [{ name: 'Roulette' }] }),
    getCasinoGames: async args => { if (down && args.category == null) throw new Error('down'); return { data: args.category ? [] : [game('pick')], meta: { total: 1 } }; },
  };
  const h = hookHarness(CATALOGUE, 'useLobbyCatalogue', ['slots', [], null], { api });
  assert.equal((await mount(h)).status, 'error');
  down = false;
  h.result().retry();
  const result = await mount(h);
  assert.equal(result.status, 'ready');
  assert.deepEqual(titles(result.shelves.all.items), ['pick']);
});

test('catalogue: every category read failing is an error too', async () => {
  const api = {
    getCasinoCategories: async () => ({ data: [{ name: 'Roulette' }, { name: 'Baccarat' }] }),
    getCasinoGames: async args => { if (args.category) throw new Error('down'); return { data: [game('pick')], meta: { total: 1 } }; },
  };
  const result = await mount(hookHarness(CATALOGUE, 'useLobbyCatalogue', ['live', [], null], { api }));
  assert.equal(result.status, 'error');
  assert.equal(result.tabsReady, true);
});

test('user lists: guests ask nothing; signed-in players get lobby-filtered Recent and Liked', async () => {
  const calls = [];
  let likedRows = [game('Speed Roulette'), game('Book of Dead', { category: 'slots' })];
  const api = {
    getLikedCasinoGames: async limit => { calls.push(['liked', limit]); return { data: likedRows }; },
    getRecentCasinoGames: async limit => { calls.push(['recent', limit]); return { data: [game('Andar Bahar'), game('Speed Roulette'), game('Sweet Bonanza', { category: 'slots' })] }; },
  };
  const LISTS = 'src/components/casino/useUserGameLists.ts';
  const guest = await mount(hookHarness(LISTS, 'useUserGameLists', ['live'], { api }));
  assert.deepEqual(plain(guest), { recent: [], liked: [], ready: true });
  assert.equal(calls.length, 0, 'a guest asks nothing');

  const auth = { isAuthenticated: true, openAuthModal() {} };
  const live = hookHarness(LISTS, 'useUserGameLists', ['live'], { api, auth });
  live.render();
  assert.equal(live.result().ready, false);
  live.runEffects();
  await flush();
  live.render();
  assert.deepEqual(calls.map(([kind, limit]) => `${kind}:${limit}`).sort(), ['liked:200', 'recent:20']);
  assert.deepEqual(titles(live.result().liked), ['Speed Roulette']);
  assert.equal(live.result().liked[0].isLiked, true);
  assert.deepEqual(titles(live.result().recent), ['Andar Bahar', 'Speed Roulette']);
  assert.deepEqual(live.result().recent.map(item => item.isLiked), [false, true]);
  assert.equal(live.result().ready, true);

  const slots = await mount(hookHarness(LISTS, 'useUserGameLists', ['slots'], { api, auth }));
  assert.deepEqual(titles(slots.liked), ['Book of Dead']);
  assert.deepEqual(titles(slots.recent), ['Sweet Bonanza']);

  // A heart saved on the server reloads Liked and re-tags Recent; the optimistic local event does not.
  likedRows = [game('Andar Bahar')];
  live.window.dispatchEvent({ type: 'stakex:liked-changed', detail: { source: 'local' } });
  await flush();
  live.render();
  assert.deepEqual(titles(live.result().liked), ['Speed Roulette']);
  live.window.dispatchEvent({ type: 'stakex:liked-changed', detail: { source: 'server' } });
  await flush();
  live.render();
  assert.deepEqual(titles(live.result().liked), ['Andar Bahar']);
  assert.deepEqual(live.result().recent.map(item => item.isLiked), [true, false]);
});

test('user lists: a heart on Recent or Liked changes at once, is saved, and rolls back when the save fails', async () => {
  const saves = deferred();
  const errors = [];
  const api = {
    getLikedCasinoGames: async () => ({ data: [game('Speed Roulette')] }),
    getRecentCasinoGames: async () => ({ data: [game('Andar Bahar'), game('Speed Roulette')] }),
    likeCasinoGame: id => saves.call(['like', id]),
    unlikeCasinoGame: id => saves.call(['unlike', id]),
  };
  const stubs = { [file('src/lib/notify.ts')]: { notify: { success() {}, message() {}, error: text => errors.push(text) } } };
  const auth = { isAuthenticated: true, openAuthModal() {} };
  const lists = hookHarness('src/components/casino/useUserGameLists.ts', 'useUserGameLists', ['live'], { api, auth, stubs });
  await mount(lists);
  const events = [];
  lists.window.addEventListener('stakex:liked-changed', event => events.push(event.detail?.source));

  const andar = lists.result().recent[0];
  const liking = lists.result().toggleLike(andar, true);
  lists.render();
  assert.deepEqual(titles(lists.result().liked), ['Speed Roulette', 'Andar Bahar'], 'Liked gains the game before the server answers');
  assert.deepEqual(lists.result().recent.map(item => item.isLiked), [true, true]);
  assert.deepEqual(saves.pending.map(entry => entry.args), [['like', 'andar-bahar']]);
  saves.pending[0].resolve({});
  await liking;
  assert.deepEqual(events, ['server'], 'a saved heart tells the other lists');

  const speed = lists.result().liked[0];
  const unliking = lists.result().toggleLike(speed, false);
  lists.render();
  assert.equal(lists.result().liked.some(item => item.gameId === 'speed-roulette'), false, 'the tile leaves Liked at once');
  assert.equal(lists.result().recent.find(item => item.gameId === 'speed-roulette').isLiked, false);
  saves.pending[1].reject(new Error('down'));
  await unliking;
  lists.render();
  assert.equal(lists.result().liked.some(item => item.gameId === 'speed-roulette'), true, 'a failed save puts it back');
  assert.equal(lists.result().recent.find(item => item.gameId === 'speed-roulette').isLiked, true);
  assert.deepEqual(errors, ['Could not update favourites']);
});

test('search: ?q= seeds the query, results ask 24 a page with the lobby args, and a stale answer is dropped', async () => {
  const answers = deferred();
  const api = { getCasinoGames: answers.call };
  const h = hookHarness('src/components/casino/useLobbySearch.ts', 'useLobbySearch', ['slots', ['Pragmatic']], { api, search: '?q=book&cat=megaways', immediateTimers: true });
  h.render();
  assert.equal(h.result().query, 'book');
  assert.equal(h.result().active, true);
  h.runEffects();
  h.render();
  assert.equal(h.result().status, 'loading');
  assert.deepEqual(answers.pending[0].args, { slots: true, page: 1, limit: 24, providers: ['Pragmatic'], search: 'book' });
  h.result().setQuery('bonanza');
  h.render();
  h.runEffects();
  assert.equal(answers.pending.length, 2);
  assert.equal(answers.pending[1].args.search, 'bonanza');
  assert.deepEqual(h.navigations.at(-1), [{ pathname: '/casino', search: '?q=bonanza&cat=megaways' }, { replace: true }]);
  answers.pending[1].resolve({ data: [game('Sweet Bonanza')], meta: { total: 30 } });
  await flush();
  answers.pending[0].resolve({ data: [game('Book of Dead')], meta: { total: 1 } });
  await flush();
  h.render();
  h.runEffects();
  assert.equal(answers.pending.length, 2, 'rerunning effects asks nothing new');
  let result = h.result();
  assert.equal(result.status, 'ready');
  assert.deepEqual(titles(result.results), ['Sweet Bonanza']);
  assert.equal(result.total, 30);
  assert.equal(result.hasMore, true);
  result.loadMore();
  result.loadMore();
  assert.equal(answers.pending.length, 3, 'one page 2');
  assert.deepEqual(answers.pending[2].args, { slots: true, page: 2, limit: 24, providers: ['Pragmatic'], search: 'bonanza' });
  answers.pending[2].resolve({ data: [game('Bonanza Gold')], meta: { total: 30 } });
  await flush();
  h.render();
  assert.deepEqual(titles(h.result().results), ['Sweet Bonanza', 'Bonanza Gold']);
  h.result().clear();
  h.render();
  h.runEffects();
  result = h.result();
  assert.equal(result.active, false);
  assert.equal(result.status, 'idle');
  assert.deepEqual(h.navigations.at(-1), [{ pathname: '/casino', search: '?cat=megaways' }, { replace: true }]);
});

test('providers param: picking the same providers again keeps the same array, so nothing reloads', () => {
  const h = hookHarness('src/components/casino/useProvidersParam.ts', 'useProvidersParam', [], { search: '?providers=Evolution' });
  h.render();
  const [before, set] = h.result();
  set(['Evolution']);
  h.render();
  assert.equal(h.result()[0], before, 'an equal pick is no change');
  set(['Evolution', 'Ezugi']);
  h.render();
  assert.deepEqual(plain(h.result()[0]), ['Evolution', 'Ezugi']);
  const two = h.result()[0];
  set([]);
  h.render();
  const none = h.result()[0];
  assert.notEqual(none, two);
  set([]);
  h.render();
  assert.equal(h.result()[0], none, 'All providers when none is picked is no change');
});

test('tab param: reads ?cat=, writes with replace and keeps ?providers=', () => {
  const h = hookHarness('src/components/casino/useLobbyTabParam.ts', 'useLobbyTabParam', [], { search: '?providers=Evolution%2CEzugi&cat=crash-games' });
  h.render();
  const [cat, setCat] = h.result();
  assert.equal(cat, 'crash-games');
  setCat('roulette');
  assert.deepEqual(h.navigations[0], [{ pathname: '/casino', search: '?providers=Evolution%2CEzugi&cat=roulette' }, { replace: true }]);
  h.render();
  h.result()[1]('all');
  assert.deepEqual(h.navigations[1], [{ pathname: '/casino', search: '?providers=Evolution%2CEzugi' }, { replace: true }], 'All needs no ?cat=');
  h.render();
  assert.equal(h.result()[0], null);
});

// ------------------------------------------------------------------ the parts (tabs, provider pills, grid, CSS)

/** Every React element in a tree (props.children followed), for clicking a button without a DOM. */
function elements(node, out = []) {
  if (Array.isArray(node)) { node.forEach(child => elements(child, out)); return out; }
  if (!node || typeof node !== 'object') return out;
  out.push(node);
  if (typeof node.type === 'function' && !node.props?.children) return out;
  elements(node.props?.children, out);
  return out;
}
const text = node => (Array.isArray(node) ? node.map(text).join('') : node && typeof node === 'object' ? text(node.props?.children) : node == null || node === false ? '' : String(node));
const buttonNamed = (tree, name) => elements(tree).find(el => el.type === 'button' && text(el.props.children) === name);

test('tabs: line tabs, the current one selected, placeholders while loading', () => {
  const picked = [];
  const tabs = [{ slug: 'all', name: 'All', kind: 'all' }, { slug: 'roulette', name: 'Roulette', kind: 'category' }, { slug: 'liked', name: 'Liked', kind: 'liked' }];
  const props = { tabs, active: 'roulette', onSelect: slug => picked.push(slug), loading: false, label: 'Game categories' };
  const h = harness('src/components/casino/LobbyLineTabs.tsx', props);
  const html = h.render();
  assert.match(html, /^<div class="nova-lobby-line-tabs" role="tablist" aria-label="Game categories">/);
  assert.match(html, /<button type="button" role="tab" data-tab="all" aria-selected="false">All<\/button>/);
  assert.match(html, /<button type="button" role="tab" data-tab="roulette" aria-selected="true" class="active">Roulette<\/button>/);
  assert.match(html, /data-tab="liked" aria-selected="false">Liked<\/button><\/div>$/);
  assert.doesNotMatch(html, /<img|<svg|<small/, 'text only: no icons, no counts');
  buttonNamed(h.module.default(props), 'Liked').props.onClick();
  assert.deepEqual(picked, ['liked']);
  props.loading = true;
  const loading = h.render();
  assert.equal((loading.match(/<span class="nova-lobby-tab-skeleton" aria-hidden="true"><\/span>/g) || []).length, 7);
  assert.doesNotMatch(loading, /role="tab"/);
});

test('providers: All providers pressed with none chosen; a pill toggles; All clears; the phone button names the count', () => {
  const changes = [];
  let opened = 0;
  const props = { providers: ['Evolution', 'Ezugi', 'Pragmatic Play'], selected: [], onChange: next => changes.push(plain(next)), onOpenDrawer: () => { opened++; }, drawerOpen: false, disabled: false };
  const h = harness('src/components/casino/ProviderPills.tsx', props);
  let html = h.render();
  assert.match(html, /<div class="nova-lobby-pills" role="group" aria-label="Providers"><span class="nova-lobby-pills-label">Providers<\/span><button type="button" aria-pressed="true" class="active">All providers<\/button><button type="button" aria-pressed="false">Evolution<\/button>/);
  assert.match(html, /<button type="button" class="nova-lobby-filter-btn" aria-haspopup="dialog" aria-expanded="false"><span>All providers<\/span><svg/);
  buttonNamed(h.module.default(props), 'Ezugi').props.onClick();
  props.selected = ['Evolution', 'Ezugi', 'Pragmatic Play'];
  buttonNamed(h.module.default(props), 'Ezugi').props.onClick();
  buttonNamed(h.module.default(props), 'All providers').props.onClick();
  assert.deepEqual(changes, [['Ezugi'], ['Evolution', 'Pragmatic Play'], []]);
  props.drawerOpen = true;
  html = h.render();
  assert.match(html, /<button type="button" aria-pressed="false">All providers<\/button>/);
  assert.match(html, /<button type="button" aria-pressed="true" class="active">Ezugi<\/button>/);
  assert.match(html, /class="nova-lobby-filter-btn" aria-haspopup="dialog" aria-expanded="true"><span>3 providers<\/span>/);
  elements(h.module.default(props)).find(el => el.props?.className === 'nova-lobby-filter-btn').props.onClick();
  assert.equal(opened, 1);
  // A provider picked by a link but missing from this lobby's list still shows, so it can be cleared.
  props.selected = ['Spribe'];
  assert.match(h.render(), /<button type="button" aria-pressed="true" class="active">Spribe<\/button>/);
  props.disabled = true;
  assert.match(h.render(), /<button type="button" aria-pressed="true" class="active" disabled="">Spribe<\/button>/);
});

test('grid: one tile per game, 24 skeletons while loading, Load more only with more and disabled while loading', () => {
  let asked = 0;
  const props = { items: [{ title: 'A', provider: 'P', gameId: 'a' }, { title: 'B', provider: 'P', gameId: 'b' }], loading: false, hasMore: false, loadingMore: false, onLoadMore: () => { asked++; } };
  const h = harness('src/components/casino/LobbyGameGrid.tsx', props);
  let html = h.render();
  assert.match(html, /^<div class="nova-lobby-grid is-d"><div class="nova-lobby-tile"[^>]*><div data-game="A"><\/div><\/div><div class="nova-lobby-tile"[^>]*><div data-game="B"><\/div><\/div><\/div>$/);
  props.loading = true;
  html = h.render();
  assert.equal((html.match(/<span class="nova-ex-tile is-skeleton" aria-hidden="true"><\/span>/g) || []).length, 24);
  assert.doesNotMatch(html, /data-game=|nova-lobby-more/);
  props.loading = false;
  props.hasMore = true;
  assert.match(h.render(), /<div class="nova-lobby-foot"><button type="button" class="nova-lobby-more">Load more<\/button><\/div>$/);
  elements(h.module.default(props)).find(el => el.props?.className === 'nova-lobby-more').props.onClick();
  assert.equal(asked, 1);
  const liked = [];
  props.onLike = (item, next) => liked.push([item.gameId, next]);
  elements(h.module.default(props)).filter(el => el.props?.item)[1].props.onLike(true);
  assert.deepEqual(liked, [['b', true]], 'a grid with onLike hands each tile its heart');
  delete props.onLike;
  props.loadingMore = true;
  assert.match(h.render(), /<button type="button" class="nova-lobby-more" disabled="" aria-busy="true"><svg[^>]*nova-lobby-spin[^>]*>[\s\S]*<\/svg><span>Loading\.\.\.<\/span><\/button>/);
});

test('shelves: a section a category with See All and arrows, two lines from six games, 24 at most, skeleton rows while loading', () => {
  const seeAll = [];
  const row = (prefix, count) => Array.from({ length: count }, (_, index) => ({ title: `${prefix}${index + 1}`, provider: 'P', gameId: `${prefix}${index + 1}` }));
  const props = {
    sections: [{ slug: 'roulette', name: 'Roulette', items: row('R', 30) }, { slug: 'baccarat', name: 'Baccarat', items: row('B', 5) }],
    loading: false,
    onSeeAll: slug => seeAll.push(slug),
  };
  const h = harness('src/components/casino/LobbyShelves.tsx', props);
  let html = h.render();
  assert.match(html, /^<div class="nova-lobby-shelves"><section class="nova-lobby-shelf" aria-labelledby="lobby-shelf-roulette"><header class="nova-lobby-shelf-head"><h2 id="lobby-shelf-roulette">Roulette<\/h2><button type="button" class="nova-lobby-link">See All<\/button><span class="nova-lobby-arrows"><button type="button" aria-label="Scroll left" aria-controls="lobby-row-roulette"><svg[\s\S]*?<\/svg><\/button><button type="button" aria-label="Scroll right" aria-controls="lobby-row-roulette"><svg[\s\S]*?<\/svg><\/button><\/span><\/header><div id="lobby-row-roulette" class="nova-lobby-row is-two-row">/);
  const roulette = html.slice(html.indexOf('id="lobby-row-roulette"'), html.indexOf('</section>'));
  assert.equal((roulette.match(/class="nova-lobby-tile"/g) || []).length, 24, 'a row shows one page, See All has the rest');
  assert.match(html, /<div id="lobby-row-baccarat" class="nova-lobby-row">(<div class="nova-lobby-tile"[^>]*><div data-game="B\d"><\/div><\/div>){5}<\/div><\/section><\/div>$/, 'fewer than six games stay on one line');
  buttonNamed(h.tree(), 'See All').props.onClick();
  assert.deepEqual(seeAll, ['roulette']);
  elements(h.tree()).find(el => el.props?.['aria-label'] === 'Scroll right').props.onClick();

  props.sections = [];
  props.loading = true;
  html = h.render();
  assert.match(html, /^<div class="nova-lobby-shelves" aria-busy="true">/);
  assert.equal((html.match(/<div class="nova-lobby-shelf is-skeleton" aria-hidden="true"><div class="nova-lobby-shelf-bar"><\/div><div class="nova-lobby-row is-two-row">/g) || []).length, 3);
  assert.equal((html.match(/class="nova-ex-tile is-skeleton"/g) || []).length, 36, 'two lines of six a row');
  props.sections = [{ slug: 'roulette', name: 'Roulette', items: row('R', 2) }];
  assert.equal((h.render().match(/class="nova-lobby-shelf is-skeleton"/g) || []).length, 1, 'one skeleton row under the rows that are in');
});

// Owner 2026-12-28 ("ek line me mobile me 2 game hi show hone chahiye"): phones show two whole tiles per line, in the
// All sections and in the tab grid.
test('css: All tab sections, two lines that scroll sideways at the grid columns, swipe and two tiles a line on phones', () => {
  const css = fs.readFileSync(file('src/components/casino/casino-lobby.css'), 'utf8');
  const section = css.slice(css.indexOf('/* D · Tabs + Grid (owner 2026-12-28) */'));
  assert.match(section, /\.nova-lobby-shelves \{[^}]*display: flex;[^}]*flex-direction: column;[^}]*gap: 36px;/);
  assert.match(section, /\.nova-lobby-shelf-head h2 \{[^}]*color: var\(--mb-ink\);[^}]*font-size: 20px;[^}]*font-weight: 700;/);
  assert.match(section, /\.nova-lobby-arrows button \{[^}]*width: 32px;[^}]*height: 32px;[^}]*--ui-radius: 999px;/);
  assert.match(section, /\.nova-ex-grid\.nova-lobby \.nova-lobby-row \{[^}]*display: grid;[^}]*grid-auto-flow: column;[^}]*grid-auto-columns: calc\(\(100% - 5 \* 14px\) \/ 6\);[^}]*gap: 26px 14px;[^}]*overflow-x: auto;/);
  assert.match(section, /\.nova-ex-grid\.nova-lobby \.nova-lobby-row\.is-two-row \{ grid-template-rows: repeat\(2, auto\); \}/);
  assert.match(section, /@container lobby \(max-width: 1245px\) \{ \.nova-ex-grid\.nova-lobby \.nova-lobby-row \{ grid-auto-columns: calc\(\(100% - 4 \* 14px\) \/ 5\); \} \}/);
  assert.match(section, /@container lobby \(max-width: 1035px\) \{ \.nova-ex-grid\.nova-lobby \.nova-lobby-row \{ grid-auto-columns: calc\(\(100% - 3 \* 14px\) \/ 4\); \} \}/);
  assert.match(section, /@container lobby \(max-width: 825px\) \{ \.nova-ex-grid\.nova-lobby \.nova-lobby-row \{ grid-auto-columns: calc\(\(100% - 2 \* 14px\) \/ 3\); \} \}/);
  const phones = section.slice(section.indexOf('@media (max-width: 800px)', section.indexOf('@container lobby (max-width: 825px)')));
  assert.match(phones, /\.nova-ex-grid\.nova-lobby \.nova-lobby-row \{ grid-auto-columns: calc\(\(100% - 10px\) \/ 2\); gap: 24px 10px; \}/, 'two tiles a line in the sections');
  assert.match(phones, /\.nova-ex-grid\.nova-lobby \.nova-lobby-grid\.is-d \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); gap: 24px 10px; \}/, 'two tiles a line in the tab grid');
  assert.match(phones, /\.nova-lobby-arrows \{ display: none; \}/);
  assert.ok(phones.length < section.length, 'the phone row comes after the container steps');
  assert.doesNotMatch(section, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i, 'tokens only');
});

test('css: the lobby is a centred 1280px column, so wide screens get a gap on both sides, and six grid columns still fit', () => {
  const section = fs.readFileSync(file('src/components/casino/casino-lobby.css'), 'utf8');
  const d = section.slice(section.indexOf('/* D · Tabs + Grid (owner 2026-12-28) */'));
  const column = d.match(/\.nova-ex-grid\.nova-lobby \{ width: 100%; max-width: (\d+)px; margin-inline: auto; \}/);
  assert.ok(column, 'a centred column');
  assert.equal(Number(column[1]), 1280, 'owner: "thoda jada gap hone chaiye"');
  const grid = d.match(/\.nova-lobby-grid\.is-d \{ grid-template-columns: repeat\(auto-fill, minmax\((\d+)px, 1fr\)\); gap: 26px (\d+)px;/);
  assert.equal(Math.floor((Number(column[1]) + Number(grid[2])) / (Number(grid[1]) + Number(grid[2]))), 6, 'six columns fit the column');
});

test('css: phones drop the title row; the search sits in the provider line after the drawer button', () => {
  const css = fs.readFileSync(file('src/components/casino/casino-lobby.css'), 'utf8');
  const d = css.slice(css.indexOf('/* D · Tabs + Grid (owner 2026-12-28) */'));
  assert.match(d, /\.nova-lobby-filters \{ display: flex; align-items: center; gap: 10px; min-width: 0; \}/);
  assert.match(d, /\.nova-lobby-filters > \.nova-lobby-providers \{ flex: 1 1 auto; \}/);
  assert.match(d, /\.nova-lobby-filters > \.nova-lobby-search \{ display: none; \}/, 'desktop keeps the search in the title row');
  const phones = d.slice(d.lastIndexOf('@media (max-width: 800px)'));
  assert.match(phones, /\.nova-lobby-head \{[^}]*position: absolute;[^}]*overflow: hidden;[^}]*clip-path: inset\(50%\);/, 'the title stays for screen readers only');
  assert.match(phones, /\.nova-lobby-head \.nova-lobby-search \{ display: none; \}/);
  assert.match(phones, /\.nova-lobby-filters \{ margin: 14px 0 16px; \}/);
  assert.match(phones, /\.nova-lobby-filters > \.nova-lobby-providers \{ flex: none; margin: 0; \}/);
  assert.match(phones, /\.nova-lobby-filters > \.nova-lobby-search \{ display: flex; flex: 1 1 auto; height: 40px; --ui-radius: 999px; \}/);
  assert.doesNotMatch(css, /nova-lobby-search-toggle|\.is-open/);
});

test('css: sticky line tabs, pink current line, six-column grid at 1440, two columns on phones, pills on one scrolling line', () => {
  const css = fs.readFileSync(file('src/components/casino/casino-lobby.css'), 'utf8');
  const start = css.indexOf('/* D · Tabs + Grid (owner 2026-12-28) */');
  assert.ok(start >= 0, 'the D section exists');
  const section = css.slice(start);
  assert.match(section, /\.nova-lobby-line-tabs \{[^}]*position: sticky;[^}]*top: var\(--header-height, 64px\);[^}]*border-bottom: 1px solid var\(--mb-line\);[^}]*--ui-radius: 0px;[^}]*background: var\(--mb-page\);/);
  assert.match(section, /\.nova-lobby-line-tabs button \{[^}]*height: 48px;[^}]*border-bottom: 2px solid transparent;[^}]*color: var\(--mb-muted\);[^}]*font-size: 15px;[^}]*font-weight: 500;/);
  assert.match(section, /\.nova-lobby-line-tabs button\.active \{[^}]*border-bottom-color: var\(--mb-red\);[^}]*color: var\(--mb-ink\);[^}]*font-weight: 700;/);
  assert.match(section, /\.nova-lobby-pills \{[^}]*flex-wrap: nowrap;[^}]*overflow-x: auto;/);
  assert.match(section, /\.nova-lobby-pills button \{[^}]*height: 36px;[^}]*--ui-radius: 999px;/);
  assert.match(section, /\.nova-lobby-pills button\.active \{[^}]*color: var\(--cin-on-page-cta\);[^}]*background: var\(--cin-page-cta\);/);
  assert.match(section, /\.nova-ex-grid\.nova-lobby \.nova-lobby-grid\.is-d \{ grid-template-columns: repeat\(auto-fill, minmax\(196px, 1fr\)\); gap: 26px 14px;/);
  assert.match(section, /\.nova-lobby-more \{[^}]*height: 44px;[^}]*--ui-radius: 999px;[^}]*color: var\(--cin-on-page-cta\);[^}]*background: var\(--cin-page-cta\);/);
  assert.match(section, /\.nova-lobby-filter-btn \{[^}]*display: none;/);
  const phones = section.slice(section.indexOf('@media (max-width: 800px)'));
  assert.match(phones, /\.nova-ex-grid\.nova-lobby \.nova-lobby-grid\.is-d \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); gap: 24px 10px; \}/);
  assert.match(phones, /\.nova-lobby-pills \{ display: none; \}/);
  assert.match(phones, /\.nova-lobby-filter-btn \{ display: inline-flex; \}/);
  assert.match(phones, /\.nova-lobby-line-tabs button \{[^}]*font-size: 14px;/);
  assert.doesNotMatch(section, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i, 'tokens only');
});

// ------------------------------------------------------------------ the lobby, the pages and the shell

const LOBBY = 'src/components/casino/CasinoLobby.tsx';
const SIGNED_IN = { isAuthenticated: true, openAuthModal() {} };
const lobbyApi = (overrides = {}) => ({
  getCasinoCategories: async () => ({ data: [{ name: 'Roulette' }, { name: 'Baccarat' }] }),
  getCasinoGames: async args => ({ data: [game(args.search ? `Found ${args.search}` : args.category ?? 'All')], meta: { total: 1 } }),
  getCasinoProviders: async () => ({ data: [{ name: 'Evolution', slug: 'evolution' }, { name: 'Ezugi', slug: 'ezugi' }] }),
  getRecentCasinoGames: async () => ({ data: [game('Andar Bahar')] }),
  getLikedCasinoGames: async () => ({ data: [game('Speed Roulette')] }),
  ...overrides,
});
/** The lobby with real hooks; ?providers= is a plain value here (useProvidersParam has its own tests). */
async function lobbyPage({ kind = 'live', api = lobbyApi(), search = '', auth, providers = [], immediateTimers = false, document } = {}) {
  const param = { value: providers, changes: [] };
  const stubs = {
    [file('src/components/casino/ProviderFilterDrawer.tsx')]: marker('drawer'),
    [file('src/components/casino/useProvidersParam.ts')]: { useProvidersParam: () => [param.value, next => { param.value = next; param.changes.push(plain(next)); }] },
  };
  const h = harness(LOBBY, { kind }, { api, stubs, search, auth, immediateTimers, pathname: kind === 'live' ? '/casino' : '/slots', ...(document ? { document } : {}) });
  h.render(); h.runEffects(); await flush();
  h.render(); h.runEffects(); await flush();
  return { ...h, param, html: () => { const html = h.render(); h.runEffects(); return html; } };
}
const handlerOwner = (tree, prop) => elements(tree).find(el => typeof el.props?.[prop] === 'function');

test('lobby: title, line tabs with Recent and Liked last for a signed-in player, the current tab from ?cat=', async () => {
  const page = await lobbyPage({ search: '?cat=baccarat', auth: SIGNED_IN });
  const html = page.html();
  assert.match(html, /^<div class="nova-ex-grid nova-lobby">/);
  assert.match(html, /<div class="nova-lobby-head"><h1 class="nova-lobby-title">Casino<\/h1><div class="nova-lobby-search">/);
  assert.match(html, /placeholder="Search games or providers…"/);
  assert.doesNotMatch(html, /nova-lobby-search-toggle/, 'phones have no search button: the field sits in the provider line');
  assert.match(html, /<div class="nova-lobby-filters"><div class="nova-lobby-providers">[\s\S]*?<\/button><\/div><div class="nova-lobby-search is-row"><svg[\s\S]*?<\/svg><input[^>]*placeholder="Search games"[^>]*aria-label="Search"[^>]*\/><\/div><\/div>/);
  assert.match(html, /role="tablist" aria-label="Game categories"><button[^>]*data-tab="all" aria-selected="false">All<\/button><button[^>]*data-tab="roulette"[^>]*>Roulette<\/button><button[^>]*data-tab="baccarat" aria-selected="true" class="active">Baccarat<\/button><button[^>]*data-tab="recent"[^>]*>Recently played<\/button><button[^>]*data-tab="liked"[^>]*>Liked<\/button><\/div>/);
  assert.match(html, /<div class="nova-lobby-pills" role="group" aria-label="Providers">[\s\S]*>Evolution<\/button>[\s\S]*>Ezugi<\/button>/);
  assert.match(html, /<div class="nova-lobby-grid is-d"><div class="nova-lobby-tile"[^>]*><div data-game="Baccarat">/);
  assert.doesNotMatch(html, /data-game="All"|nova-lobby-hero|nova-lobby-rail|nova-lounge/);
  assert.match(html, /data-stub="drawer"/);

  const slotCalls = [];
  const guest = await lobbyPage({ kind: 'slots', api: lobbyApi({ getCasinoGames: async args => { slotCalls.push(plain(args)); return { data: [game('Slot')], meta: { total: 1 } }; } }) });
  const slots = guest.html();
  assert.ok(slotCalls.length >= 3, 'All and both categories');
  for (const args of slotCalls) { assert.equal(args.slots, true); assert.equal('liveOnly' in args, false); }
  assert.match(slots, /<h1 class="nova-lobby-title">Slots<\/h1>/);
  assert.match(slots, /placeholder="Search slots or providers…"/);
  assert.doesNotMatch(slots, /data-tab="recent"|data-tab="liked"/, 'a guest has no Recent or Liked tab');
});

test('lobby: All lists each category as its own section, like the lobby before D; See All opens the tab at the top', async () => {
  const scrolled = [];
  const main = { getBoundingClientRect: () => ({ top: -900 }), scrollIntoView: options => scrolled.push(plain(options)) };
  const page = await lobbyPage({ document: { getElementById: id => (id === 'casino-main' ? main : null) } });
  let html = page.html();
  assert.match(html, /data-tab="all" aria-selected="true"/);
  assert.match(html, /<div class="nova-lobby-shelves"><section class="nova-lobby-shelf" aria-labelledby="lobby-shelf-roulette">[\s\S]*<div data-game="Roulette"><\/div>[\s\S]*<section class="nova-lobby-shelf" aria-labelledby="lobby-shelf-baccarat">[\s\S]*<div data-game="Baccarat"><\/div>/);
  assert.doesNotMatch(html, /data-game="All"|nova-lobby-grid/, 'All lists the categories, not one grid');
  assert.match(html, /nova-lobby-pills/, 'the provider pills stay on All');
  handlerOwner(page.tree(), 'onSeeAll').props.onSeeAll('baccarat');
  html = page.html();
  assert.equal(page.location.search, '?cat=baccarat');
  assert.match(html, /<div class="nova-lobby-grid is-d"><div class="nova-lobby-tile"[^>]*><div data-game="Baccarat">/);
  assert.doesNotMatch(html, /nova-lobby-shelves/);
  assert.deepEqual(scrolled, [{ block: 'start' }], 'the tab opens at the top of the lobby, not halfway down the rows');

  // Still loading: skeleton rows, never the All grid first.
  const late = deferred();
  const loading = await lobbyPage({ api: lobbyApi({ getCasinoGames: args => (args.category ? late.call(args) : Promise.resolve({ data: [game('All')], meta: { total: 1 } })) }) });
  html = loading.html();
  assert.match(html, /<div class="nova-lobby-shelves" aria-busy="true"><div class="nova-lobby-shelf is-skeleton"/);
  assert.doesNotMatch(html, /data-game=/);

  // No categories with games: the All grid, so the lobby is never empty while games exist.
  const flat = (await lobbyPage({ api: lobbyApi({ getCasinoCategories: async () => ({ data: [] }) }) })).html();
  assert.match(flat, /<div class="nova-lobby-grid is-d"><div class="nova-lobby-tile"[^>]*><div data-game="All">/);
  assert.doesNotMatch(flat, /nova-lobby-shelves/);
});

test('lobby: unknown ?cat= shows All; picking a tab clears the search', async () => {
  const unknown = (await lobbyPage({ search: '?cat=nope' })).html();
  assert.match(unknown, /data-tab="all" aria-selected="true" class="active"/);
  assert.match(unknown, /aria-labelledby="lobby-shelf-roulette"/);

  const page = await lobbyPage({ search: '?q=roul&cat=nope', immediateTimers: true });
  assert.match(page.html(), /Search results/);
  handlerOwner(page.tree(), 'onSelect').props.onSelect('roulette');
  page.html();
  const html = page.html();
  assert.equal(page.location.search, '?cat=roulette');
  assert.doesNotMatch(html, /Search results/);
  assert.match(html, /data-tab="roulette" aria-selected="true" class="active"/);
  assert.match(html, /data-game="Roulette"/);
});

test('lobby: ?cat= of a tab still loading shows skeletons, not All', async () => {
  const baccarat = deferred();
  const api = lobbyApi({ getCasinoGames: args => (args.category === 'Baccarat' ? baccarat.call(args) : Promise.resolve({ data: [game(args.category ?? 'All')], meta: { total: 1 } })) });
  const page = await lobbyPage({ search: '?cat=baccarat', api });
  let html = page.html();
  assert.equal((html.match(/class="nova-lobby-tab-skeleton"/g) || []).length, 7);
  assert.equal((html.match(/class="nova-ex-tile is-skeleton"/g) || []).length, 24);
  assert.doesNotMatch(html, /data-game=/, 'the deep link does not flash All');
  baccarat.pending[0].resolve({ data: [game('Baccarat')], meta: { total: 1 } });
  await flush();
  html = page.html();
  assert.match(html, /data-tab="baccarat" aria-selected="true"/);
  assert.match(html, /data-game="Baccarat"/);
});

test('lobby: providers hidden on Recent and Liked; the provider-empty panel with Clear providers on an emptied tab', async () => {
  const likedPage = await lobbyPage({ search: '?cat=liked', auth: SIGNED_IN });
  assert.equal(typeof handlerOwner(likedPage.tree(), 'onLike')?.props.onLike, 'function', 'Recent and Liked hearts go through the lists');
  const liked = likedPage.html();
  assert.match(liked, /data-tab="liked" aria-selected="true"/);
  assert.match(liked, /data-game="Speed Roulette"/);
  assert.doesNotMatch(liked, /nova-lobby-providers|nova-lobby-more/);
  assert.match(liked, /<div class="nova-lobby-filters"><div class="nova-lobby-search is-row">/, 'the phone search stays on Recent and Liked');

  const api = lobbyApi({ getCasinoGames: async args => (args.category === 'Baccarat' ? { data: [], meta: { total: 0 } } : { data: [game(args.category ?? 'All')], meta: { total: 1 } }) });
  const page = await lobbyPage({ search: '?cat=baccarat', providers: ['Ezugi'], api });
  const html = page.html();
  assert.match(html, /data-tab="baccarat" aria-selected="true"/, 'the emptied tab stays');
  assert.match(html, /<div class="nova-lobby-panel"><strong>No games from these providers<\/strong><p>Pick other providers or clear the filter\.<\/p><button type="button" class="nova-lobby-btn">Clear providers<\/button><\/div>/);
  buttonNamed(page.tree(), 'Clear providers').props.onClick();
  assert.deepEqual(page.param.changes, [[]]);

  // Without a provider filter an empty category is no tab, so the same link opens All.
  const plainLink = (await lobbyPage({ search: '?cat=baccarat', api })).html();
  assert.doesNotMatch(plainLink, /data-tab="baccarat"/);
  assert.match(plainLink, /data-tab="all" aria-selected="true"/);
});

test('lobby: search results replace the grid', async () => {
  const page = await lobbyPage({ search: '?q=roul', immediateTimers: true });
  const html = page.html();
  assert.equal((html.match(/<input[^>]*value="roul"/g) || []).length, 2, 'the title-row field and the provider-line field show one query');
  assert.match(html, /<section class="nova-lobby-results" aria-labelledby="nova-lobby-search-title"><header class="nova-lobby-results-head"><h2 id="nova-lobby-search-title">Search results<\/h2><span class="nova-lobby-count">1<\/span><button type="button" class="nova-lobby-link">Clear<\/button><\/header><div class="nova-lobby-grid is-d"><div class="nova-lobby-tile"[^>]*><div data-game="Found roul">/);
  assert.doesNotMatch(html, /nova-lobby-shelves/);
  buttonNamed(page.tree(), 'Clear').props.onClick();
  page.html();
  assert.match(page.html(), /<div class="nova-lobby-shelves"><section class="nova-lobby-shelf"/);
});

test('lobby: typing in the provider-line field searches like the title-row field', async () => {
  const page = await lobbyPage({ immediateTimers: true });
  const inputs = elements(page.tree()).filter(el => el.type === 'input');
  assert.equal(inputs.length, 2);
  inputs[1].props.onChange({ target: { value: 'roul' } });
  page.html();
  await flush();
  const html = page.html();
  assert.match(html, /Search results/);
  assert.match(html, /data-game="Found roul"/);
  assert.equal(page.location.search, '?q=roul');
});

test('lobby: error panel with Try again; empty lobby panel', async () => {
  // Only the All page down: the category rows still show (it is the fallback grid, not the lobby).
  const allDown = await lobbyPage({ api: lobbyApi({ getCasinoGames: async args => { if (args.category == null) throw new Error('down'); return { data: [game(args.category)], meta: { total: 1 } }; } }) });
  let html = allDown.html();
  assert.doesNotMatch(html, /nova-lobby-panel is-error/);
  assert.match(html, /aria-labelledby="lobby-shelf-roulette"[\s\S]*<div data-game="Roulette">/);
  handlerOwner(allDown.tree(), 'onSelect').props.onSelect('baccarat');
  html = allDown.html();
  assert.match(html, /<div class="nova-lobby-grid is-d"><div class="nova-lobby-tile"[^>]*><div data-game="Baccarat">/, 'a loaded category tab shows its games');

  let down = true;
  const api = lobbyApi({ getCasinoGames: async args => { if (down) throw new Error('down'); return { data: [game(args.category ?? 'All')], meta: { total: 1 } }; } });
  const page = await lobbyPage({ api });
  assert.match(page.html(), /<div class="nova-lobby-panel is-error" role="alert"><strong>Games could not be loaded\.<\/strong><p>Check your connection and try again\.<\/p><button type="button" class="nova-lobby-btn is-primary">Try again<\/button><\/div>/);
  down = false;
  buttonNamed(page.tree(), 'Try again').props.onClick();
  page.html();
  await flush();
  assert.match(page.html(), /aria-labelledby="lobby-shelf-roulette"[\s\S]*<div data-game="Roulette">/);

  const empty = await lobbyPage({ api: lobbyApi({ getCasinoCategories: async () => ({ data: [] }), getCasinoGames: async () => ({ data: [], meta: { total: 0 } }) }) });
  assert.match(empty.html(), /<div class="nova-lobby-panel"><strong>No games are available right now<\/strong><p>Please check again later\.<\/p><\/div>/);
});

test('pages: both pages render CasinoLobby with their kind and keep usePageSEO', () => {
  for (const [page, kind] of [['src/pages/Casino.tsx', 'live'], ['src/pages/Slots.tsx', 'slots']]) {
    const source = fs.readFileSync(file(page), 'utf8');
    assert.match(source, new RegExp(`<CasinoLobby kind="${kind}" />`), page);
    assert.match(source, /usePageSEO\(\{/, page);
    assert.match(source, /nova-exchange-home\.css/, page);
    assert.match(source, /casino-lobby\.css/, page);
    assert.doesNotMatch(source, /CategorySections|CasinoSearch|LoungeFeature|UserGamesSection|useLobbyTotal/, page);
  }
  for (const component of ['CasinoLobby', 'LobbyLineTabs', 'ProviderPills', 'LobbyGameGrid', 'LobbyTile']) {
    assert.doesNotMatch(fs.readFileSync(file(`src/components/casino/${component}.tsx`), 'utf8'), /text-white|gold|#[0-9a-f]{3,8}\b/i, component);
  }
});

test('shell: no rail and no sports rail on /casino and /slots', () => {
  const source = fs.readFileSync(file('src/layouts/MainLayout.tsx'), 'utf8');
  assert.doesNotMatch(source, /LOBBY_RAIL_SLOT_ID|nova-lobby-sidebar|nova-shell-lobby/);
  assert.match(source, /const isLobbyPage = pathname === "\/casino" \|\| pathname === "\/slots";/);
  assert.match(source, /const shellMode = isLobbyPage \|\| !sportsEnabled \? " nova-shell-nosports" : "";/);
  assert.match(source, /\{sportsEnabled && !isLobbyPage \? <Sidebar \/> : null\}/);
});
