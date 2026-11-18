import assert from 'node:assert/strict'
import { test } from 'vitest'
import { contrastRatio, flatten, parseColor } from './contrast'

test('parses hex, rgb and rgba', () => {
  assert.deepEqual(parseColor('#0071e3'), [0, 113, 227, 1])
  assert.deepEqual(parseColor('rgba(52,199,89,.17)'), [52, 199, 89, 0.17])
  assert.deepEqual(parseColor('rgb(1, 2, 3)'), [1, 2, 3, 1])
})
test('black on white is 21 to 1', () => assert.equal(Math.round(contrastRatio([0, 0, 0], [255, 255, 255])), 21))
test('a translucent colour is flattened over its background', () =>
  assert.deepEqual(flatten([0, 0, 0, 0.5], [255, 255, 255]), [127.5, 127.5, 127.5]))
