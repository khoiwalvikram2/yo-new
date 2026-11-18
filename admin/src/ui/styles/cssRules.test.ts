import { test } from 'vitest'
import assert from 'node:assert/strict'
import { checkCss } from './cssRules'

test('flags a pixel font size', () => assert.deepEqual(checkCss('.a{font-size:13px}'), ['font-size: 13px']))
test('flags a pixel size inside the font shorthand', () =>
  assert.deepEqual(checkCss('.a{font:600 12px/1 var(--font-ui)}'), ['font-size: 12px']))
test('allows token, inherit and em font sizes', () =>
  assert.deepEqual(checkCss('.a{font-size:var(--t-body)}.b{font-size:inherit}.c{font-size:1em}'), []))
test('flags a hex colour', () => assert.deepEqual(checkCss('.a{color:#fff}'), ['hex: #fff']))
test('ignores anything inside a comment', () => assert.deepEqual(checkCss('/* #fff 13px [data-skin] */.a{color:var(--ink)}'), []))
test('flags a data-skin selector', () => assert.deepEqual(checkCss(":global(html:not([data-skin='classic'])) .a{color:var(--ink)}"), ['data-skin: [data-skin']))
test('flags the old radius token', () => assert.deepEqual(checkCss('.a{border-radius:var(--ui-radius)}'), ['ui-radius: var(--ui-radius)']))
