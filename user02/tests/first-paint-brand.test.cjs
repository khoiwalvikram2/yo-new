// The browser tab's first paint (owner 2026-12-28: "refresh krta hu to NOVA likha huaa ta hai google tab me thode time
// k liye"): index.html shows the name and icon the last visit saved (src/lib/firstPaintBrand.ts) before any script
// loads; a first visit shows the address (an empty title) until the settings arrive, never a built-in product name.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { root } = require('./load-source.cjs');

const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('index.html shows the saved site name and icon before any script loads', () => {
  const html = read('index.html');
  const brand = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('stakex_site_title'));
  assert.ok(brand, 'a first-paint brand script');
  assert.ok(html.indexOf('rel="icon"') < html.indexOf(brand) && html.indexOf('<title>') < html.indexOf(brand), 'it runs after the icon link and the title');
  const run = (saved, blocked = false) => {
    const icon = { href: '/nova/favicon.svg', setAttribute(name, value) { if (name === 'href') this.href = value; } };
    const document = { title: '', querySelector: selector => (selector === 'link[rel="icon"]' ? icon : null) };
    const localStorage = { getItem(key) { if (blocked) throw new Error('Storage unavailable'); return saved[key] ?? null; } };
    vm.runInNewContext(brand, { window: { localStorage }, document });
    return { title: document.title, icon: icon.href };
  };
  const saved = { stakex_site_title: 'asiaclub', stakex_site_favicon: 'https://asiaclub.live/api/site-assets/icon.png' };
  assert.deepEqual(run(saved), { title: 'asiaclub', icon: 'https://asiaclub.live/api/site-assets/icon.png' });
  assert.deepEqual(run({ stakex_site_title: 'asiaclub' }), { title: 'asiaclub', icon: '/nova/favicon.svg' });
  assert.deepEqual(run({}), { title: '', icon: '/nova/favicon.svg' });
  assert.deepEqual(run(saved, true), { title: '', icon: '/nova/favicon.svg' }, 'blocked storage keeps the defaults');
});

test('index.html reads the keys the settings save', () => {
  const html = read('index.html');
  const source = read('src/lib/firstPaintBrand.ts');
  for (const key of ['stakex_site_title', 'stakex_site_favicon']) {
    assert.ok(html.includes(`'${key}'`), `index.html reads ${key}`);
    assert.ok(source.includes(`'${key}'`), `firstPaintBrand.ts saves ${key}`);
  }
});

test('a build with no site name set starts with an empty title, never NOVA', () => {
  assert.ok(!/'NOVA'/.test(read('vite.config.ts')), 'vite.config.ts has no NOVA fallback');
  const name = read('.env.production').match(/^VITE_API_APP_NAME=(.*)$/m);
  assert.ok(name, '.env.production keeps the key, so a development .env name cannot reach a build');
  assert.equal(name[1].trim(), '');
});
