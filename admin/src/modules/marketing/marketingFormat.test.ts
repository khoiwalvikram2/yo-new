import { test } from 'vitest'
import assert from 'node:assert/strict'
import { countLine } from './marketingFormat'

test('countLine joins the section and the count, and leaves out what is unknown', () => {
  assert.equal(countLine('Growth', 3, 'campaign', 'campaigns'), 'Growth · 3 campaigns')
  assert.equal(countLine('Growth', 1, 'campaign', 'campaigns'), 'Growth · 1 campaign')
  assert.equal(countLine('Growth', undefined, 'campaign', 'campaigns'), 'Growth')
  assert.equal(countLine(null, 1200, 'bundle', 'bundles'), '1,200 bundles')
  assert.equal(countLine(null, undefined, 'bundle', 'bundles'), undefined)
})
