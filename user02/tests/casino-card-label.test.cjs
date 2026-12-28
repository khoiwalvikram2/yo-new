// Casino card (owner 2026-12-17, the "3 Card Brag" picture, "es type se lekin niche hone chaiye provider and game
// name"; then, on Cinema Night, "golden border ko chodekr baki ... waise hi kr do phle wala"): the card is a rounded
// dark tile with NO gold anywhere, the art runs flush at the top, and under it the provider pill (green dot) straddles
// the art's bottom edge, centred, above the game name, centred in a dark strip. One stylesheet,
// loaded after every other, restyles the shared CasinoCard in the /casino and /slots lobby (every card the player
// panel renders comes through LobbyTile there); the card's markup is unchanged.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const SHEET = 'src/styles/casino-card-label.css';
const CARD = 'html body .nova-lobby .nova-game-card';

/** A selector list split on its top-level commas (not those inside :is(...)). */
function selectorList(text) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')') depth -= 1;
    else if (text[i] === ',' && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((s) => s.trim());
}

/** The declarations of the first rule whose selector list includes `selector` exactly. */
function rule(css, selector) {
  const flat = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const match of flat.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (selectorList(match[1]).includes(selector)) return match[2];
  }
  return null;
}

function assertDeclares(css, selector, declarations) {
  const body = rule(css, selector);
  assert.ok(body, `a rule for ${selector}`);
  for (const declaration of declarations) assert.ok(body.includes(declaration), `${selector} { ${declaration} }`);
  return body;
}

test('the label stylesheet loads after every other stylesheet the app imports, cinema.css included', () => {
  const main = read('src/main.tsx');
  const imports = [...main.matchAll(/import\s+['"]([^'"]+\.css)['"]/g)].map((m) => m[1]);
  assert.equal(imports.at(-1), './styles/casino-card-label.css', 'the last stylesheet import in main.tsx');
});

test('the whole card is a rounded dark tile without a border, also on hover (no gold frame)', () => {
  const css = read(SHEET);
  const card = assertDeclares(css, CARD, ['border: 0', 'overflow: hidden', 'background: var(--card-label-bg)']);
  assert.match(card, /--ui-radius: 12px/, 'rounded corners through the radius policy');
  assertDeclares(css, `${CARD}:hover`, ['border: 0']);
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /gold|#D4A537/i, 'no gold anywhere on the card');
});

test('the art runs flush into the frame, square cornered', () => {
  const css = read(SHEET);
  assertDeclares(css, `${CARD} .nova-game-art`, ['--ui-radius: 0px']);
  // cinema.css gives the art, the image and its placeholder 12px of their own (html body .nova-lobby .nova-game-art img).
  assertDeclares(css, `${CARD} .nova-game-art img`, ['--ui-radius: 0px']);
  assertDeclares(css, `${CARD} .nova-game-placeholder`, ['--ui-radius: 0px']);
  // The card clips the art's focus ring, so the ring sits inside it.
  assertDeclares(css, `${CARD} .nova-game-art:focus-visible`, ['outline-offset: -3px']);
});

test('the label sits under the art, centred, above the art button but not catching its clicks', () => {
  const css = read(SHEET);
  assertDeclares(css, `${CARD} .nova-game-copy`, [
    'display: flex',
    'flex-direction: column',
    'align-items: center',
    'padding: calc(200% / 3) 0 0',
    'z-index: 4',
    'pointer-events: none',
  ]);
  assertDeclares(css, `${CARD} .nova-game-copy .nova-game-name`, [
    'display: block',
    'text-align: center',
    'color: var(--card-label-ink)',
    'background: transparent',
    'border: 0',
    'white-space: nowrap',
    'text-overflow: ellipsis',
    '-webkit-line-clamp: unset',
  ]);
});

test('the provider pill comes first and straddles the art\'s bottom edge, led by a green dot', () => {
  const css = read(SHEET);
  assertDeclares(css, `${CARD} .nova-game-copy > p`, [
    'order: -1',
    'margin: -12px 0 0',
    'border: 1px solid var(--card-label-edge)',
    'background: var(--card-label-pill)',
    '--ui-radius: 999px',
    'white-space: nowrap',
    'text-overflow: ellipsis',
  ]);
  const dot = assertDeclares(css, `${CARD} .nova-game-copy > p::before`, ['background: var(--card-label-dot)', '--ui-radius: 50%']);
  assert.ok(dot.includes('border-radius: var(--ui-radius)'), 'a pseudo-element is outside the radius policy');
});

test('the card colours stay the same in light and dark mode', () => {
  const css = read(SHEET);
  for (const token of ['--card-label-bg', '--card-label-ink', '--card-label-pill', '--card-label-dot'])
    assert.match(css, new RegExp(`${token}: #[0-9A-Fa-f]{6}; /\\* theme: fixed \\*/`), token);
  assert.doesNotMatch(css, /html\.dark/, 'one look in both modes');
});

test('a soft tinted shadow rises from the very bottom of the card, under the game name, up into the picture (owner 2026-12-28)', () => {
  const css = read(SHEET);
  const shade = rule(css, `${CARD} .nova-game-art-shade`);
  assert.ok(shade, 'the art shade is styled (casino-lobby.css hides it otherwise)');
  assert.match(shade, /display: block;/);
  assert.match(shade, /inset: 0;/, 'the whole card: "jha provider name and game name hai usk niche se"');
  assert.doesNotMatch(shade, /aspect-ratio/, 'not the picture only');
  assert.match(shade, /z-index: 0;/, 'above the picture, under the hover wash (z-index 1) and Play Now');
  assert.match(shade, /opacity: 1;/);
  // Tinted with the site's action colour (owner 2026-12-28: "jo set hai pink type ka color usi type ka casino card ka
  // shadow ... admin me change krne se bhi change ho jaye"): --mb-red is that colour, set from the admin's player theme.
  const background = shade.match(/background: ([^;]+);/)[1];
  assert.match(background, /^linear-gradient\(0deg, color-mix\(in srgb, var\(--mb-red\) \d+%, var\(--card-label-bg\)\) 0, /, 'the glow starts at the card\'s bottom edge, under the name');
  assert.match(background, /color-mix\(in srgb, var\(--mb-red\) \d+%, var\(--card-label-bg\)\) 46px, /, 'still dark at the top of the name strip, so the picture fades into it');
  assert.match(background, /color-mix\(in srgb, var\(--mb-red\) \d+%, transparent\) calc\(46px \+ \d+%\), /, 'a faint haze over the bottom of the picture');
  assert.match(background, /transparent calc\(46px \+ \d+%\)\)$/, 'and the top of the picture stays clear');
  assert.doesNotMatch(background, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|gold/i, 'no fixed colour: the admin colour or nothing');
  assert.match(read('../shared/src/theme/playerTheme.ts'), /'--mb-red': c\.action,/, 'the admin player theme sets --mb-red from its action colour');
  assert.match(read('src/lib/playerTheme.ts'), /shared\/src\/theme\/playerTheme/, 'and this app applies that theme');
  assert.match(shade, /pointer-events: none;/);
});
