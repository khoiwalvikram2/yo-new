// user02 Cinema Night (owner 2026-12-17: "D · Cinema Night — Apple TV style, black, full-bleed hero, pink wala kr do";
// canvas 345FqoeTwmK6Mw5Q17k69B board D; rules in user02/DESIGN-CINEMA.md).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root } = require('./load-source.cjs');

const read = file => fs.readFileSync(path.join(root, file), 'utf8');

// The adverts stay where they were (owner 2026-12-17: "jha banner section tha vha banner section hi rhega"): the home
// opens with the banner section, and no game hero takes its place.
test('the home opens with the banner section, as before; no game hero above it', () => {
  const home = read('src/components/nova/exchange-home/NovaExchangeHome.tsx');
  assert.match(home, /is-nosports'}`}>\s*<div className="nova-ex-main">\s*<PromotionFolio \/>/);
  assert.doesNotMatch(home, /CinemaHero/);
  assert.ok(!fs.existsSync(path.join(root, 'src/components/nova/exchange-home/CinemaHero.tsx')));
});

test('cinema.css loads last and carries the Apple TV chrome: pill nav, capsule Deposit, round search and avatar, pink active tab', () => {
  const main = read('src/main.tsx');
  assert.ok(main.indexOf("'./styles/cinema.css'") > main.indexOf("'./styles/trader.css'"), 'cinema.css follows trader.css');
  // The card label came back without its gold (owner 2026-12-17: "golden border ko chodekr baki ... phle wala").
  assert.doesNotMatch(read('src/styles/casino-card-label.css').replace(/\/\*[\s\S]*?\*\//g, ''), /gold|#D4A537/i, 'the card label has no gold');
  const css = read('src/styles/cinema.css');
  for (const rule of [
    '.nova-a-nav-link.is-active',
    '--cin-cta',
    '.nova-header-primary',
    '.nova-profile-initials',
    '.nova-dock-item.is-active',
    '.nova-game-card',
  ]) assert.ok(css.includes(rule), rule);
  assert.match(css, /\.nova-dock-item\.is-active \{[^}]*color: var\(--mb-red\)/);
});

// Home Live Casino / Slots rows (owner 2026-12-17: "es section ko bhi thoda profectional redesing kro"): the tiles wear
// the casino card's label (dark rounded tile, provider pill on the art's bottom edge, name centred under it), the
// stray round play buttons become one white play button over the art on hover, the drifting row fades at its edges
// instead of chopping a tile, the head loses its hairline, and See All and the arrows are capsule buttons.
test('home game rows: casino-card tiles, play over the art, faded edges, capsule See All and arrows', () => {
  const css = read('src/styles/cinema.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const body = selector => {
    const match = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(m => m[1].split(',').map(s => s.trim()).includes(selector));
    assert.ok(match, `a rule for ${selector}`);
    return match[2];
  };
  const has = (selector, ...declarations) => { const b = body(selector); for (const d of declarations) assert.ok(b.includes(d), `${selector} { ${d} }`); };
  const STRIP = 'html body .nova-ex-home .gw-home-strip';
  has(`${STRIP} > .nova-ex-section-head.nova-ex-nameplate`, 'box-shadow: none');
  has(`${STRIP} .nova-ex-strip-track`, 'mask-image: linear-gradient(to right');
  has(`${STRIP} .nova-ex-tile`, '--ui-radius: 12px', 'overflow: hidden', 'background: var(--strip-card)');
  has(`${STRIP} .nova-ex-tile-name`, 'flex-direction: column-reverse', 'align-items: center');
  has(`${STRIP} .nova-ex-tile-name small`, 'margin: -12px 0 0', '--ui-radius: 999px', 'background: var(--strip-pill)');
  has(`${STRIP} .nova-ex-tile-name small::before`, 'border-radius: var(--ui-radius)', 'background: var(--strip-dot)');
  has(`${STRIP} .nova-ex-tile-name strong`, 'color: var(--strip-ink)', 'text-align: center');
  has(`${STRIP} .nova-ex-tile-play`, 'position: absolute', 'aspect-ratio: 3 / 2', 'opacity: 0');
  has('html body .nova-ex-home .nova-ex-nameplate .nova-ex-head-tools .nova-ex-section-all', '--ui-radius: 999px', 'border: 1px solid var(--mb-line)');
  has('html body .nova-ex-home .nova-ex-nameplate .nova-ex-head-tools .nova-ex-section-arrows button', '--ui-radius: 50%', 'border: 1px solid var(--mb-line)');
});

// Home Casino lounge (owner 2026-12-17: "Casino lounge es wale section ko bho profectional bnao"): the mosaic stays;
// the head loses its hairline, tiles are 14px with a soft lift on hover, the provider is the cards' glass pill with a
// green dot, the feature tile carries a white Play capsule, and the other tiles show one white round button on hover
// instead of the dark corner squares. Phones keep a small glass corner button (no hover there).
test('home Casino lounge: pill provider, white Play capsule on the feature, centre play on hover, no hairline', () => {
  const css = read('src/styles/cinema.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  const has = (selector, ...declarations) => {
    const match = rules.find(m => m[1].split(',').map(s => s.trim()).includes(selector));
    assert.ok(match, `a rule for ${selector}`);
    for (const d of declarations) assert.ok(match[2].includes(d), `${selector} { ${d} }`);
  };
  const LG = 'html body .nova-ex-home .lg';
  has(`${LG} > .nova-ex-section-head.nova-ex-nameplate`, 'box-shadow: none');
  has(`${LG} .lg-portal`, '--ui-radius: 14px');
  has(`${LG} .lg-kicker`, '--ui-radius: 999px', 'text-transform: none');
  has(`${LG} .lg-kicker::before`, 'border-radius: var(--ui-radius)', 'background: var(--lg-dot)');
  has(`${LG} .lg-enter`, '--ui-radius: 50%', 'opacity: 0', 'background: var(--cin-cta)');
  has(`${LG} .lg-cell.is-feature .lg-enter`, '--ui-radius: 999px', 'opacity: 1');
  has(`${LG} .lg-cell.is-feature .lg-enter-label`, 'display: inline');
  has(`${LG} .lg-more`, '--ui-radius: 999px');
  // Phones: the corner button stays visible (outranks casino-lounge.css's phone rules).
  has(`${LG} .lg-grid .lg-enter`, 'opacity: 1');
  has(`${LG} .lg-grid .lg-cell:nth-child(7n+1) .lg-enter`, 'background: var(--cin-cta)');
});

// Home Live Casino / Slots rows (owner 2026-12-28: "home page k es section me bhi hone chaiye"): the same tinted shadow as
// the lobby's casino cards rises from the bottom of each tile, under the name, in the admin's action colour (--mb-red).
test('home game rows: the casino cards\' tinted bottom shadow, in the admin action colour', () => {
  const css = read('src/styles/cinema.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const selector = 'html body .nova-ex-home .gw-home-strip .nova-ex-tile:not(.is-skeleton)::after';
  const match = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(m => m[1].split(',').map(s => s.trim()).includes(selector));
  assert.ok(match, `a rule for ${selector}`);
  const body = match[2];
  for (const d of ['content: ""', 'position: absolute', 'inset: 0', 'z-index: 1', 'pointer-events: none']) assert.ok(body.includes(d), d);
  const home = body.match(/background: ([^;]+);/)[1];
  const lobby = read('src/styles/casino-card-label.css').replace(/\/\*[\s\S]*?\*\//g, '').match(/\.nova-game-art-shade \{[^}]*background: ([^;]+);/)[1];
  assert.equal(home, lobby.replace(/--card-label-bg/g, '--strip-card'), 'one shadow on every casino card');
  assert.match(home, /var\(--mb-red\)/);
});

// Light theme (owner 2026-12-28: "home page pye light them jo mark kiya o text shwo nhi ho rha hai"): the home rows sit
// on the page with no panel, so the Crash Zone loses its night sky there and its white heading vanished on the light
// page. On the light page its heading, buttons and See-all tile take the page's ink; the round and the game tiles keep
// their own dark, and the dark theme (a black page) keeps the zone as it was.
test('home Crash Zone on the light page: heading, buttons and See-all tile take the page ink, not the night sky white', () => {
  const css = read('src/styles/cinema.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  const body = selector => {
    const match = rules.find(m => m[1].split(',').map(s => s.trim()).includes(selector));
    assert.ok(match, `a rule for ${selector}`);
    return match[2];
  };
  const has = (selector, ...declarations) => { const b = body(selector); for (const d of declarations) assert.ok(b.includes(d), `${selector} { ${d} }`); };
  const CZ = 'html:not(.dark) body .nova-ex-home > .nova-ex-main > .cz';
  has(CZ, 'color: var(--mb-ink)');
  has(`${CZ} .cz-stars`, 'display: none');
  has(`${CZ} .cz-title`, 'color: var(--mb-ink)');
  has(`${CZ} .cz-tagline`, 'color: var(--mb-muted)');
  has(`${CZ} .cz-count`, 'color: var(--mb-muted)');
  for (const part of ['.cz-see-all', '.cz-arrows button', '.cz-more', '.cz-feedback button']) {
    has(`${CZ} ${part}`, 'background: var(--mb-panel)', 'color: var(--mb-ink)', 'box-shadow: inset 0 0 0 1px var(--mb-line)');
  }
  has(`${CZ} .cz-see-all:hover`, 'background: var(--mb-hover)');
  has(`${CZ} .cz-see-all-tile`, 'color: var(--mb-ink)', 'background: var(--mb-panel)');
  has(`${CZ} .cz-see-all-tile:hover`, 'background: var(--mb-hover)');
  for (const part of ['.cz-see-all-more', '.cz-see-all-hint']) has(`${CZ} ${part}`, 'color: var(--mb-muted)');
  has(`${CZ} .cz-feedback p`, 'color: var(--mb-error)');

  // The pill keeps the zone's amber, dark enough to read on the light page.
  const lum = hex => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  const pill = body(`${CZ} .cz-pill`).match(/color: (#[0-9A-Fa-f]{6})/)[1];
  const page = read('src/styles/matchbook-tokens.css').match(/--mb-page: (#[0-9A-Fa-f]{6})/)[1];
  assert.ok(contrast(pill, page) >= 4.5, `pill ${pill} on page ${page}: ${contrast(pill, page).toFixed(2)}`);
  assert.ok(contrast(pill, '#FFFFFF') >= 4.5, `pill ${pill} on white`);

  // Only the light page changes: no dark-theme rule restyles the zone.
  assert.ok(!rules.some(m => /html\.dark[^{]*\.cz\b/.test(m[1])), 'the dark theme keeps the night-sky zone');
});

// The header's round buttons are true circles (owner 2026-12-28, guest phone header: "them change krne ka toggle proper
// round nhi hai"): the guest row narrowed the theme and search buttons to 36px but left them 44px tall, so the
// theme button's glass circle was an oval. Any rule that sizes them gives the same width and height.
test('the header\'s round theme and search buttons are as tall as they are wide, guest phones included', () => {
  const sized = [];
  for (const file of ['src/components/topbar-controls.css', 'src/styles/trader.css', 'src/styles/cinema.css']) {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!/\.nova-(theme-icon|mobile-search)\b/.test(selector) || /\bsvg\s*$/.test(selector.trim())) continue;
      const width = body.match(/(?:^|[;\s])width:\s*([^;]+);/);
      if (!width) continue;
      const height = body.match(/(?:^|[;\s])height:\s*([^;]+);/);
      sized.push(selector.trim());
      assert.ok(height && height[1].trim() === width[1].trim(), `${file}: ${selector.trim()} is ${width[1].trim()} wide but ${height ? height[1].trim() : 'not set'} tall`);
      const minWidth = body.match(/min-width:\s*([^;]+);/);
      const minHeight = body.match(/min-height:\s*([^;]+);/);
      if (minWidth) assert.ok(minHeight && minHeight[1].trim() === minWidth[1].trim(), `${file}: ${selector.trim()} min-width ${minWidth[1].trim()} without the same min-height`);
    }
  }
  assert.ok(sized.some(s => s.includes('.is-guest')), 'the guest phone row sizes them');
});
