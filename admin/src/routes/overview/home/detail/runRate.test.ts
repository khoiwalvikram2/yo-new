import { test } from 'vitest'
import assert from 'node:assert/strict'
import { projectMonth } from './runRate'

test('projects the month from the days gone', () => {
  assert.equal(projectMonth(1000, 10, 30), 3000)
  assert.equal(projectMonth(-50, 5, 31), -310)
})

test('no days gone projects zero', () => {
  assert.equal(projectMonth(500, 0, 31), 0)
})
