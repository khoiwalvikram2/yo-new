import { test, describe } from 'vitest'
import assert from 'node:assert/strict'
import { countFrame } from './countFrame'

describe('countFrame', () => {
  test('starts at from and ends at to', () => {
    assert.equal(countFrame(100, 200, 0, 500), 100)
    assert.equal(countFrame(100, 200, 500, 500), 200)
  })

  test('never leaves the range, even for a late or early frame', () => {
    for (const e of [-50, 10, 260, 499, 900, Number.NaN]) {
      const v = countFrame(486000, 498000, e, 480)
      assert.ok(v >= 486000 && v <= 498000, `${e}: ${v}`)
    }
  })

  test('counts down as well as up', () => {
    const v = countFrame(200, 100, 250, 500)
    assert.ok(v < 200 && v > 100)
  })

  test('eases out: most of the way is covered early', () => {
    assert.ok(countFrame(0, 100, 250, 500) > 75)
  })
})
