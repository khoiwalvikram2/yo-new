// The header logo and the first-paint favicon are the site's own (owner 2026-12-17): user02 serves asiaclub, and the
// AsiaSport247 artwork checked in by 90d7049 showed there instead of the logo uploaded in the admin's Branding.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { loader, root } = require('./load-source.cjs');

function renderLogo(logo) {
  const Logo = loader({
    [path.join(root, 'src/hooks/useAppSettings.ts')]: { useLogo: () => logo },
    'react-router-dom': { Link: ({ to, className, children }) => React.createElement('a', { href: to, className }, children) },
  })('src/components/Logo.tsx').default;
  return renderToStaticMarkup(React.createElement(Logo));
}

test('the header shows the logo uploaded in the admin, never the AsiaSport247 artwork', () => {
  const html = renderLogo({ logoSrc: 'data:image/png;base64,QUJD', siteTitle: 'Asia Club' });
  assert.match(html, /<img[^>]+src="data:image\/png;base64,QUJD"/);
  assert.doesNotMatch(html, /asia-sport247/i);
});

test('without an uploaded logo the header names the site in the wordmark', () => {
  const html = renderLogo({ logoSrc: null, siteTitle: 'Asia Club' });
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /Asia Club/);
  assert.doesNotMatch(html, /asia-sport247/i);
});

test('no page source and no first-paint icon points at the AsiaSport247 artwork', () => {
  const hits = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(tsx?|css)$/.test(entry.name) && /asia-sport247/i.test(fs.readFileSync(full, 'utf8'))) hits.push(path.relative(root, full));
    }
  };
  walk(path.join(root, 'src'));
  if (/asia-sport247/i.test(fs.readFileSync(path.join(root, 'index.html'), 'utf8'))) hits.push('index.html');
  assert.deepEqual(hits, []);
});
