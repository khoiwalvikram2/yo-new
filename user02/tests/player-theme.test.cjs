// user/tests/player-theme.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { loader } = require('./load-source.cjs');

const plain = value => JSON.parse(JSON.stringify(value)); // objects made inside the loader's realm
const lib = loader()('src/lib/playerTheme.ts');
const shared = loader()('../shared/src/theme/playerTheme.ts');
const preset = id => plain(shared.PLAYER_THEME_PRESETS.find(item => item.id === id).colors);

// Cinema Night (owner 2026-12-17: pink, not the gold the admin theme painted): user02 keeps its own colours. An admin
// Player Theme's colours are never written, and a block left by an older build or the cached settings is removed.
test('Cinema Night keeps its own colours: an admin Player Theme writes no style, and an old block is removed', () => {
  const doc = new JSDOM('<!doctype html><html><head><link rel="stylesheet" href="app.css"></head><body></body></html>').window.document;
  for (const id of ['royal-blue', ...shared.PLAYER_THEME_PRESETS.map(item => item.id)]) {
    lib.applyPlayerTheme({ colors: preset(id) }, doc);
    assert.equal(doc.getElementById('mb-player-theme'), null, id);
  }
  lib.applyPlayerTheme({ colors: { ...preset('royal-blue'), action: '#B45309' } }, doc);
  assert.equal(doc.getElementById('mb-player-theme'), null, 'a custom gold action is not applied');
  const old = doc.createElement('style'); old.id = 'mb-player-theme'; old.textContent = 'html:root{--mb-red:#B45309}'; doc.head.appendChild(old);
  lib.applyPlayerTheme({ colors: preset('royal-blue') }, doc);
  assert.equal(doc.getElementById('mb-player-theme'), null, 'a block from before is removed');
  lib.applyPlayerTheme(null, doc);
  assert.equal(doc.getElementById('mb-player-theme'), null);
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
