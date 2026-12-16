import { test } from 'vitest'
import assert from 'node:assert/strict'
import { runRate } from './runRate'

test('projects the month from the days gone', () => {
  const r = runRate({ value: 1000, previous: 800, daysElapsed: 10, daysInMonth: 30 })
  assert.equal(r.perDay, 100)
  assert.equal(r.projected, 3000)
  assert.equal(r.pct, 25)
})

test('no days gone projects zero; no previous has no percent', () => {
  const r = runRate({ value: 500, previous: 0, daysElapsed: 0, daysInMonth: 31 })
  assert.equal(r.projected, 0)
  assert.equal(r.pct, null)
})

test('a fall against a negative previous is measured on its size', () => {
  assert.equal(runRate({ value: -50, previous: -100, daysElapsed: 1, daysInMonth: 30 }).pct, 50)
})
