// user/tests/player-theme.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { loader } = require('./load-source.cjs');

const plain = value => JSON.parse(JSON.stringify(value)); // objects made inside the loader's realm
const lib = loader()('src/lib/playerTheme.ts');
const shared = loader()('../shared/src/theme/playerTheme.ts');
const preset = id => plain(shared.PLAYER_THEME_PRESETS.find(item => item.id === id).colors);

// Owner 2026-12-28 ("edhar se jo theme select krte hai vhi theme user02 me apply hone chahiye"): the admin's Theme Colors
// (App Configuration, Branding & Theme) reach user02, as they do user01. This replaces the 2026-12-17 rule that kept
// user02 pink whatever the admin saved. Matchbook Red, the default, injects nothing, so with no theme saved user02 keeps
// its own Cinema Night look.
test('the admin Theme Colors reach user02: one style block, kept last, updated and removed; Matchbook keeps Cinema Night', () => {
  const doc = new JSDOM('<!doctype html><html><head><link rel="stylesheet" href="app.css"></head><body></body></html>').window.document;
  lib.applyPlayerTheme({ colors: preset('royal-blue') }, doc);
  const style = doc.getElementById('mb-player-theme');
  assert.ok(style, 'Royal Blue writes the block');
  assert.equal(doc.head.lastElementChild, style);
  assert.match(style.textContent, /^html:root:not\(\.dark\)\{--mb-red:#1D4ED8;/);
  assert.match(style.textContent, /\nhtml\.dark:root\{[^}]*--mb-page:#0F1520/, 'the dark surfaces come too');

  doc.head.appendChild(doc.createElement('style')); // a stylesheet injected later (Vite does this in dev)
  lib.applyPlayerTheme({ colors: { ...preset('royal-blue'), action: '#047857' } }, doc);
  assert.equal(doc.querySelectorAll('#mb-player-theme').length, 1);
  assert.equal(doc.head.lastElementChild.id, 'mb-player-theme');
  assert.match(doc.getElementById('mb-player-theme').textContent, /--mb-red:#047857/);

  for (const id of shared.PLAYER_THEME_PRESETS.map(item => item.id).filter(id => id !== 'matchbook')) {
    lib.applyPlayerTheme({ colors: preset(id) }, doc);
    assert.match(doc.getElementById('mb-player-theme').textContent, new RegExp('--mb-red:' + preset(id).action + ';'), id);
  }
  lib.applyPlayerTheme({ colors: plain(shared.MATCHBOOK_COLORS) }, doc);
  assert.equal(doc.getElementById('mb-player-theme'), null, 'Matchbook Red writes nothing: Cinema Night stays');
  lib.applyPlayerTheme(null, doc);
  assert.equal(doc.getElementById('mb-player-theme'), null, 'no theme saved: Cinema Night stays');
});

test('a dark-affecting change writes the html.dark block, and an invalid colour removes the style', () => {
  const doc = new JSDOM('<!doctype html><html><head></head><body></body></html>').window.document;
  const base = preset('royal-blue');
  lib.applyPlayerTheme({ colors: { ...base, dark: { ...base.dark, panel: '#101820' } } }, doc);
  const css = doc.getElementById('mb-player-theme').textContent;
  assert.match(css, /\nhtml\.dark:root\{[^}]*--mb-panel:#101820/);
  assert.match(css, /^html:root:not\(\.dark\)\{/);
  lib.applyPlayerTheme({ colors: { ...base, action: 'not-a-colour' } }, doc);
  assert.equal(doc.getElementById('mb-player-theme'), null, 'an invalid colour injects nothing');
});

// Cinema Night's own pink tokens that the shared theme does not derive (LIVE badges, section-bar figures, link hover,
// focus) must lean on the themed tokens, or they stay pink on a Royal Blue site. With no theme they keep today's values.
test('the pink tokens the shared theme does not derive follow the themed ones, and keep their Cinema Night values', () => {
  const css = require('node:fs').readFileSync(require('node:path').resolve(__dirname, '../src/styles/matchbook-tokens.css'), 'utf8');
  const block = selector => {
    const at = css.indexOf('\n' + selector + ' {');
    assert.ok(at >= 0, selector);
    const body = css.slice(at, css.indexOf('\n}', at));
    return Object.fromEntries([...body.matchAll(/(--mb-[a-z0-9-]+):\s*([^;]+);/g)].map(match => [match[1], match[2].trim()]));
  };
  const light = block(':root');
  const dark = { ...light, ...block('html.dark') };
  const followers = ['--mb-live', '--mb-on-live', '--mb-bar-muted', '--mb-link-hover', '--mb-link-hover-on-chrome', '--mb-focus-border', '--mb-focus-ring'];
  for (const [mode, map] of [['light', light], ['dark', dark]]) {
    for (const token of followers) {
      assert.ok(map[token], `${mode} ${token} is declared`);
      assert.match(map[token], /var\(--mb-/, `${mode} ${token} leans on a themed token: ${map[token]}`);
      assert.doesNotMatch(map[token], /#[0-9a-f]{3,8}\b|rgb\(/i, `${mode} ${token} has no colour literal`);
    }
  }
  const resolve = (map, value) => { const only = /^var\((--mb-[a-z0-9-]+)\)$/.exec(value); return only ? resolve(map, map[only[1]]) : value; };
  const today = {
    light: { '--mb-live': '#FF375F', '--mb-on-live': '#141518', '--mb-bar-muted': '#FF375F', '--mb-link-hover-on-chrome': '#FF89A1', '--mb-focus-border': '#D70040' },
    dark: { '--mb-live': '#FF375F', '--mb-on-live': '#141518', '--mb-bar-muted': '#FF6482', '--mb-focus-border': '#FF6482' },
  };
  for (const [mode, map] of [['light', light], ['dark', dark]]) {
    for (const [token, value] of Object.entries(today[mode])) assert.equal(resolve(map, map[token]), value, `${mode} ${token}`);
  }
  assert.match(light['--mb-focus-ring'], /^color-mix\(in srgb, var\(--mb-red\) 35%, transparent\)$/);
  assert.match(dark['--mb-focus-ring'], /^color-mix\(in srgb, var\(--mb-red\) 40%, transparent\)$/);
  assert.match(light['--mb-link-hover'], /^color-mix\(in srgb, var\(--mb-link\) \d+%, black\)$/);
  assert.match(dark['--mb-link-hover'], /^color-mix\(in srgb, var\(--mb-link\) \d+%, white\)$/);
});

test('the app setting is read from its JSON string, leniently, and gives the icon set', () => {
  assert.deepEqual(plain(lib.parsePlayerThemeSetting(JSON.stringify({ sportsIconStyle: '3d' }))), { sportsIconStyle: '3d' });
  assert.deepEqual(plain(lib.parsePlayerThemeSetting({ sportsIconStyle: 'flat' })), { sportsIconStyle: 'flat' });
  assert.equal(lib.parsePlayerThemeSetting('not json'), null);
  assert.equal(lib.parsePlayerThemeSetting(null), null);
  assert.equal(lib.playerSportsIconStyle(null), 'default');
  assert.equal(lib.playerSportsIconStyle({ sportsIconStyle: '3d' }), '3d');
});

test('a chrome or action change reaches the brand and charcoal tokens the CSS uses', () => {
  const css = shared.playerThemeCss({ ...plain(shared.MATCHBOOK_COLORS), action: '#1D4ED8', chrome: '#1E293B' });
  for (const token of ['--mb-brand-top', '--mb-brand-edge', '--mb-nav-active', '--mb-chrome-field', '--mb-chrome-edge', '--mb-chrome-hero-end']) {
    assert.ok(css.includes(`${token}:`), token);
  }
});
