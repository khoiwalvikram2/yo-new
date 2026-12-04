import { test, describe, afterEach } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, render } from '@testing-library/react'
import { formatMoney, Money } from './Money'

afterEach(cleanup)
const f = (negative: boolean, digits: string, unit: '' | 'L' | 'Cr' | 'M' | 'B' = '') => ({ negative, digits, unit })

describe('formatMoney', () => {
  test('groups the Indian way', () => assert.deepEqual(formatMoney(120000), f(false, '1,20,000')))
  test('shortens lakhs', () => assert.deepEqual(formatMoney(1240900, { short: true }), f(false, '12.41', 'L')))
  test('shortens crores', () => assert.deepEqual(formatMoney(25000000, { short: true }), f(false, '2.50', 'Cr')))
  test('leaves small values whole when short', () => assert.deepEqual(formatMoney(86500, { short: true }), f(false, '86,500')))
  test('carries the sign separately', () => assert.deepEqual(formatMoney(-1840000, { short: true }), f(true, '18.40', 'L')))
  test('groups the Western way with decimals', () =>
    assert.deepEqual(formatMoney(1250.5, { units: 'western', decimals: 2 }), f(false, '1,250.50')))
  test('shortens millions', () => assert.deepEqual(formatMoney(1250000, { short: true, units: 'western' }), f(false, '1.25', 'M')))
  test('shortens billions', () => assert.deepEqual(formatMoney(3400000000, { short: true, units: 'western' }), f(false, '3.40', 'B')))

  test('edges: zero', () => assert.deepEqual(formatMoney(0, { short: true }), f(false, '0')))
  test('edges: just under a lakh stays whole', () => assert.deepEqual(formatMoney(99999, { short: true }), f(false, '99,999')))
  test('edges: exactly a lakh', () => assert.deepEqual(formatMoney(100000, { short: true }), f(false, '1.00', 'L')))
  test('edges: exactly a crore', () => assert.deepEqual(formatMoney(10000000, { short: true }), f(false, '1.00', 'Cr')))
  test('edges: a negative small value', () => assert.deepEqual(formatMoney(-450, { short: true }), f(true, '450')))
  test('edges: just under a million stays whole in Western units', () =>
    assert.deepEqual(formatMoney(999999, { short: true, units: 'western' }), f(false, '999,999')))
  test('a value that rounds up to 100 lakh rolls into crores', () =>
    assert.deepEqual(formatMoney(9999999, { short: true }), f(false, '1.00', 'Cr')))
  test('a negative that rounds to zero carries no sign', () => assert.deepEqual(formatMoney(-0.2), f(false, '0')))
  test('rolls 999,999,999 into billions in Western units', () =>
    assert.deepEqual(formatMoney(999999999, { short: true, units: 'western' }), f(false, '1.00', 'B')))
  test('a value that is not finite shows a dash', () => {
    for (const v of [NaN, Infinity, -Infinity]) assert.deepEqual(formatMoney(v), f(false, '\u2014'))
  })
  test('decimals apply to values that are not shortened', () => assert.deepEqual(formatMoney(1234.5, { decimals: 2 }), f(false, '1,234.50')))
})

describe('Money', () => {
  test('keeps the full value in its title', () => {
    const { container } = render(<Money value={1240900} short />)
    const el = container.firstElementChild as HTMLElement
    assert.equal(el.title, '₹12,40,900')
    assert.equal(el.textContent, '₹12.41L')
  })

  test('uses the symbol it is given', () => {
    const { container } = render(<Money value={1250000} short symbol="$" units="western" />)
    const el = container.firstElementChild as HTMLElement
    assert.equal(el.title, '$1,250,000')
    assert.equal(el.textContent, '$1.25M')
  })

  test('shows a negative with a minus sign and a title that says so', () => {
    const { container } = render(<Money value={-1840000} short />)
    const el = container.firstElementChild as HTMLElement
    assert.equal(el.textContent, '−₹18.40L')
    assert.equal(el.title, '−₹18,40,000')
  })

  test('the title keeps the paise whatever the visible decimals', () => {
    const { container, rerender } = render(<Money value={1250.5} />)
    const el = () => container.firstElementChild as HTMLElement
    assert.equal(el().textContent, '₹1,251')
    assert.equal(el().title, '₹1,250.50')
    rerender(<Money value={1240950.75} short />)
    assert.equal(el().textContent, '₹12.41L')
    assert.equal(el().title, '₹12,40,950.75')
    rerender(<Money value={-1840000.4} />)
    assert.equal(el().title, '−₹18,40,000.40')
  })

  test('a whole amount keeps a whole title', () => {
    const { container } = render(<Money value={1250} decimals={2} />)
    const el = container.firstElementChild as HTMLElement
    assert.equal(el.textContent, '₹1,250.00')
    assert.equal(el.title, '₹1,250.00')
  })

  test('a value that is not finite shows a dash with a matching title', () => {
    const { container } = render(<Money value={NaN} short />)
    const el = container.firstElementChild as HTMLElement
    assert.equal(el.title, '\u2014')
    assert.equal(el.textContent, '\u2014')
  })

  test('full value shows decimals when asked', () => {
    const { container } = render(<Money value={1250.5} decimals={2} units="western" symbol="$" />)
    assert.equal(container.textContent, '$1,250.50')
  })
})
