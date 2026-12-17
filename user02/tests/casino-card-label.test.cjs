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

test('poster and wide rows drop their own tile frame and wear the card\'s', () => {
  const css = read(SHEET);
  assertDeclares(css, 'html body .nova-lobby :is(.nova-lobby-track, .nova-lobby-grid):is(.is-poster, .is-wide) > .nova-lobby-tile', [
    'padding: 0',
    'border: 0',
    '--ui-radius: 12px',
  ]);
  // Poster: the square art keeps its blurred frame (the tile's), and the strip under it is dark.
  assertDeclares(css, 'html body .nova-lobby .is-poster .nova-game-card', ['background: transparent']);
  assertDeclares(css, 'html body .nova-lobby .is-poster .nova-game-card .nova-game-copy', [
    'padding-top: 100%',
    'background: var(--card-label-bg) content-box',
  ]);
  // Wide: the art on the left, the pill and the name centred beside it, clear of the Play label in the corner.
  assertDeclares(css, 'html body .nova-lobby .is-wide .nova-game-card .nova-game-copy', [
    'justify-content: center',
    'padding: 8px 12px 30px calc(48% + 12px)',
  ]);
  assertDeclares(css, 'html body .nova-lobby .is-wide .nova-game-card .nova-game-copy > p', ['margin: 0']);
});

test('the card colours stay the same in light and dark mode', () => {
  const css = read(SHEET);
  for (const token of ['--card-label-bg', '--card-label-ink', '--card-label-pill', '--card-label-dot'])
    assert.match(css, new RegExp(`${token}: #[0-9A-Fa-f]{6}; /\\* theme: fixed \\*/`), token);
  assert.doesNotMatch(css, /html\.dark/, 'one look in both modes');
});
