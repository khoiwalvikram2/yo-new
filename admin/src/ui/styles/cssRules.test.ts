import { test } from 'vitest'
import assert from 'node:assert/strict'
import { checkCss, checkPageCss, checkWeights } from './cssRules'

test('flags a pixel font size', () => assert.deepEqual(checkCss('.a{font-size:13px}'), ['font-size: 13px']))
test('flags a pixel size inside the font shorthand', () =>
  assert.deepEqual(checkCss('.a{font:600 12px/1 var(--font-ui)}'), ['font-size: 12px']))
test('allows token, inherit and em font sizes', () =>
  assert.deepEqual(checkCss('.a{font-size:var(--t-body)}.b{font-size:inherit}.c{font-size:1em}'), []))
test('flags a hex colour', () => assert.deepEqual(checkCss('.a{color:#fff}'), ['hex: #fff']))
test('ignores anything inside a comment', () => assert.deepEqual(checkCss('/* #fff 13px [data-skin] */.a{color:var(--ink)}'), []))
test('flags a data-skin selector', () => assert.deepEqual(checkCss(":global(html:not([data-skin='classic'])) .a{color:var(--ink)}"), ['data-skin: [data-skin']))
test('flags the old radius token', () => assert.deepEqual(checkCss('.a{border-radius:var(--ui-radius)}'), ['ui-radius: var(--ui-radius)']))
test('flags a weight past 600, in the property and in the font shorthand', () =>
  assert.deepEqual(checkCss('.a{font-weight:700}.b{font:650 var(--t-cap)/1 var(--font-ui)}.c{font-weight:bold !important}'), [
    'font-weight: 700',
    'font-weight: bold',
    'font-weight: 650',
  ]))
test('allows the three weights and inherited ones', () =>
  assert.deepEqual(checkCss('.a{font-weight:400}.b{font-weight:500}.c{font:600 var(--t-cap)/1 var(--font-ui)}.d{font-weight:inherit}.e{font:inherit}'), []))
test('a page stylesheet may keep a hex for now, never a heavy weight or a pixel font size', () =>
  assert.deepEqual(checkPageCss('.a{color:#fff;font-weight:800;font-size:11px}.b{font:12px/1.6 ui-monospace}'), [
    'font-weight: 800',
    'font-size: 11px',
    'font-size: 12px',
  ]))
test('a shell stylesheet is held to the weights only', () =>
  assert.deepEqual(checkWeights('.a{font-size:9px;font-weight:700;color:#fff}'), ['font-weight: 700']))
