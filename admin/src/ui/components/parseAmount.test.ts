import { test } from 'vitest'
import assert from 'node:assert/strict'
import { parseAmount } from './parseAmount'

for (const [raw, value] of [['5000', 5000], ['5,000', 5000], ['1,20,000', 120000], ['120,000', 120000], ['10k', 10000],
  ['10 K', 10000], ['1.5L', 150000], ['1.5 lakh', 150000], ['1.1L', 110000], ['2cr', 20000000], ['1.5m', 1500000],
  ['₹ 2 00 000', 200000], ['$1,250.50', 1250.5], ['  750  ', 750], ['.5', 0.5], ['.5L', 50000], ['5.', 5], ['₹ 2L', 200000],
  [String(Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER]] as const)
  test(`reads ${raw}`, () => assert.equal(parseAmount(raw), value))
test('empty is null', () => assert.equal(parseAmount('   '), null))
for (const raw of ['abc', '1,5L', '₹', '-500', '1e5', '12k5', '1.2.3', '99999999999999999999', String(Number.MAX_SAFE_INTEGER + 2)])
  test(`${raw} is not an amount`, () => assert.equal(parseAmount(raw), undefined))
