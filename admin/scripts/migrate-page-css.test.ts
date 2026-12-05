// Run with: node --test scripts/migrate-page-css.test.ts   (from admin/)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { listStylesheets, migrateCss, nearestSize, parseColorTokens } from './migrate-page-css.ts'

const TOKENS = parseColorTokens(`
:root { --mint: #33e1a9; }
:root, [data-theme="light"] { --surf: #ffffff; --acc: #595afc; --acc-on: #ffffff; --ink: #111111; }
[data-theme="dark"] { --surf: #161618; --acc: #595afc; --acc-on: #ffffff; --ink: #f5f5f7; }
@media (prefers-reduced-transparency: reduce) { :root, [data-theme="light"], [data-theme="dark"] { --glass: #000000; } }
`)
const run = (css: string) => migrateCss(css, TOKENS)
const rules = (css: string) => run(css).changes.map(c => `${c.rule} ${c.from} -> ${c.to}`)

test('the five sizes: nearest token, a tie goes up, nothing under the caption', () => {
  const pick = [10, 11, 11.5, 12, 12.5, 13, 13.5, 14, 15, 16, 17, 19, 22, 23, 24, 28, 34].map(px => `${px}:${nearestSize(px)}`)
  assert.deepEqual(pick, [
    '10:cap', '11:cap', '11.5:cap', '12:cap', '12.5:sec', '13:sec', '13.5:body', '14:body', '15:body',
    '16:head', '17:head', '19:head', '22:head', '23:head', '24:title', '28:title', '34:title',
  ])
})

test('a weight past 600 becomes 600', () => {
  assert.equal(run('.amount { font-weight: 700; }').css, '.amount { font-weight: 600; }')
  assert.equal(run('.badge{font-weight:800 !important}').css, '.badge{font-weight:600 !important}')
  assert.deepEqual(rules('.x { font-weight: bold; }'), ['weight bold -> 600'])
})

test('a title, heading, name, label or header cell becomes 500, and each such call is listed', () => {
  const out = run(`.cardTitle { font-weight: 650; }
.panel .sectionHead h3 { font-weight: 700; }
.playerName { font-weight: 600; }
.table th { font-weight: 600; }
.title, .amount { font-weight: 700; }
.value { font-weight: 600; }`)
  assert.equal(out.css, `.cardTitle { font-weight: 500; }
.panel .sectionHead h3 { font-weight: 500; }
.playerName { font-weight: 500; }
.table th { font-weight: 500; }
.title, .amount { font-weight: 600; }
.value { font-weight: 600; }`)
  assert.deepEqual(out.changes.map(c => `${c.line} ${c.selector} ${c.rule}`), [
    '1 .cardTitle weight-title',
    '2 .panel .sectionHead h3 weight-title',
    '3 .playerName weight-title',
    '4 .table th weight-title',
    '5 .title, .amount weight',
  ])
})

test('a link, the primary cell text, a tab and the current item (.active) are 500 too; a count, the main button (.primary) or an "active" figure is not', () => {
  assert.deepEqual(rules(`.rowLink { font-weight: 700; }
.name a { font-weight: 650; }
.primaryText { font-weight: 650; }
.tab { font-weight: 700; }
.menuItem.active { font-weight: 700; }
.figureLabel { font-weight: 700; }
.tabCount { font-weight: 700; }
.playerValue { font-weight: 700; }
.primaryButton { font-weight: 700; }
.primary { font-weight: 700; }
.activeBetting { font-weight: 700; }`), [
    'weight-title 700 -> 500',
    'weight-title 650 -> 500',
    'weight-title 650 -> 500',
    'weight-title 700 -> 500',
    'weight-title 700 -> 500',
    'weight-title 700 -> 500',
    'weight 700 -> 600',
    'weight 700 -> 600',
    'weight 700 -> 600',
    'weight 700 -> 600',
    'weight 700 -> 600',
  ])
})

test('a header or label loses its capitals and its tracking; other capitals are listed, not touched', () => {
  const out = run(`.table th {
  color: var(--ink-3);
  font-weight: 600;
  letter-spacing: .05em;
  text-transform: uppercase;
}
.liveNow { text-transform: uppercase; }
.title { letter-spacing: -.02em; }
.codeInput { letter-spacing: .12em; }
.eyebrow{text-transform:uppercase;letter-spacing:.08em}`)
  assert.equal(out.css, `.table th {
  color: var(--ink-3);
  font-weight: 500;
}
.liveNow { text-transform: uppercase; }
.title { letter-spacing: -.02em; }
.codeInput { letter-spacing: .12em; }
.eyebrow{}`)
  assert.deepEqual(out.leftovers.map(l => `${l.line} ${l.selector} ${l.rule}`), ['7 .liveNow uppercase'])
})

test('a pixel font size becomes its token, with the matching line height', () => {
  assert.equal(
    run('.meta {\n  color: red;\n  font-size: 11.5px;\n}').css,
    '.meta {\n  color: red;\n  font-size: var(--t-cap);\n  line-height: var(--l-cap);\n}',
  )
  assert.equal(run('.a{font-size:13px;line-height:1.4}').css, '.a{font-size:var(--t-sec);line-height:var(--l-sec)}')
  assert.equal(run('.a { font-size: 12.5px; line-height: 18px; }').css, '.a { font-size: var(--t-sec); line-height: var(--l-sec); }')
  assert.equal(run('.a{font-size:16px}').css, '.a{font-size:var(--t-head);line-height:var(--l-head)}')
  // a tight line (pills, big figures) keeps its own line height
  assert.equal(run('.big { font-size: 24px; line-height: 1.1; }').css, '.big { font-size: var(--t-title); line-height: 1.1; }')
})

test('a line height that centres text in a fixed height is kept and listed', () => {
  const out = run('.pill { height: 24px; font-size: 12px; line-height: 24px; }')
  assert.equal(out.css, '.pill { height: 24px; font-size: var(--t-cap); line-height: 24px; }')
  assert.deepEqual(out.leftovers.map(l => l.rule), ['line-height'])
})

test('the font shorthand: size, line height and weight', () => {
  assert.equal(run('.mono { font: 12px/1.6 ui-monospace, monospace; }').css, '.mono { font: var(--t-cap)/var(--l-cap) ui-monospace, monospace; }')
  assert.equal(run('.b { font: 700 11px ui-monospace; }').css, '.b { font: 600 var(--t-cap)/var(--l-cap) ui-monospace; }')
  assert.equal(run('.c { font: inherit; }').css, '.c { font: inherit; }')
})

test('a size it cannot map is left and listed; relative sizes are left alone', () => {
  const out = run('.a { font-size: clamp(20px, 3vw, 28px); }\n.b { font-size: 0.92em; }')
  assert.equal(out.css, '.a { font-size: clamp(20px, 3vw, 28px); }\n.b { font-size: 0.92em; }')
  assert.deepEqual(out.leftovers.map(l => `${l.line} ${l.rule} ${l.text}`), ['1 font-size clamp(20px, 3vw, 28px)'])
})

test('a hex becomes the token with exactly that value, in the theme the rule applies to', () => {
  const out = run(`.a { color: #FFF; background: #595AFC; border-color: #33e1a9; }
:global([data-theme='dark']) .c { background: #161618; }
.d { background: #161618; box-shadow: 0 0 0 1px #123456; }`)
  assert.equal(out.css, `.a { color: var(--acc-on); background: var(--acc); border-color: var(--mint); }
:global([data-theme='dark']) .c { background: var(--surf); }
.d { background: #161618; box-shadow: 0 0 0 1px #123456; }`)
  assert.deepEqual(out.leftovers.map(l => `${l.line} ${l.rule} ${l.text}`), ['3 hex #161618', '3 hex #123456'])
})

test('in a themed rule a token that is the same in both themes wins over one that only matches in that theme', () => {
  const tokens = parseColorTokens(`
:root, [data-theme="light"] { --prime-h: #2c2c30; --acc-on: #ffffff; }
[data-theme="dark"] { --prime-h: #ffffff; --acc-on: #ffffff; }`)
  assert.equal(
    migrateCss(":global([data-theme='dark']) .head { --ink: #FFFFFF; }", tokens).css,
    ":global([data-theme='dark']) .head { --ink: var(--acc-on); }",
  )
})

test('comments, at-rules and keyframes are left as they are', () => {
  const css = `/* 700 #fff 12px */
@font-face { font-family: X; font-weight: 700; }
@keyframes pop { from { opacity: 0; } }
.a { /* keep 700 */ font-weight: 700; }
@media (max-width: 639px) {
  .a { font-size: 12px; }
}`
  assert.equal(run(css).css, `/* 700 #fff 12px */
@font-face { font-family: X; font-weight: 700; }
@keyframes pop { from { opacity: 0; } }
.a { /* keep 700 */ font-weight: 600; }
@media (max-width: 639px) {
  .a { font-size: var(--t-cap); line-height: var(--l-cap); }
}`)
})

test('running it twice changes nothing the second time', () => {
  const once = run('.t th { font-size: 11px; font-weight: 650; text-transform: uppercase; letter-spacing: .05em; color: #fff; }')
  const twice = run(once.css)
  assert.equal(twice.css, once.css)
  assert.deepEqual(twice.changes, [])
})

test('it lists the stylesheets under the given folders, minus the excluded ones, and stays inside its root', () => {
  const root = mkdtempSync(join(tmpdir(), 'migrate-css-'))
  for (const dir of ['routes/a', 'routes/payments', 'routes/a/deep']) mkdirSync(join(root, dir), { recursive: true })
  for (const file of ['routes/a/A.module.css', 'routes/a/deep/B.css', 'routes/a/C.tsx', 'routes/payments/P.module.css']) writeFileSync(join(root, file), '')
  assert.deepEqual(listStylesheets(root, ['routes'], ['routes/payments']), ['routes/a/A.module.css', 'routes/a/deep/B.css'])
  assert.throws(() => listStylesheets(root, ['../elsewhere'], []), /outside/)
})
