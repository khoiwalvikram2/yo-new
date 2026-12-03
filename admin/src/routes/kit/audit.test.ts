import { test } from 'vitest'
import assert from 'node:assert/strict'
import { auditPage, isTooSmall } from './audit'

test('a 28px icon button is too small for a 32px minimum', () => assert.equal(isTooSmall(28, 28, 32), true))
test('half a pixel of rounding is forgiven', () => assert.equal(isTooSmall(31.6, 40, 32), false))

test('text sizes are collected from elements that hold text', () => {
  const root = document.createElement('div')
  root.innerHTML = '<span style="font-size:13px">a</span><span style="font-size:11px">b</span><i></i>'
  document.body.append(root)
  assert.deepEqual(auditPage(root, 32).textSizes, [11, 13])
  root.remove()
})

test('text inside [hidden] is skipped', () => {
  const root = document.createElement('div')
  root.innerHTML = '<div hidden><span style="font-size:9px">x</span></div><span style="font-size:13px">y</span>'
  document.body.append(root)
  assert.deepEqual(auditPage(root, 32).textSizes, [13])
  root.remove()
})

test('an icon-only button under the minimum is reported', () => {
  const root = document.createElement('div')
  root.innerHTML = '<button id="small" aria-label="x"></button><button>Save</button>'
  document.body.append(root)
  const rect = { width: 28, height: 28, top: 0, left: 0, right: 28, bottom: 28, x: 0, y: 0, toJSON() {} }
  root.querySelector('#small')!.getBoundingClientRect = () => rect as DOMRect
  assert.equal(auditPage(root, 32).smallTargets.length, 1)
  root.remove()
})
