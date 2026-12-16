import { test } from 'vitest'
import assert from 'node:assert/strict'
import { effectiveCommission, ggrChartRows, rawAmount } from './agentHomeModel'
test('effective zero wins over a non-zero original calculated amount', () => {
  assert.equal(effectiveCommission({ effectiveCalculatedTotal: 0, calculatedTotal: 9000 }), 0)
  assert.equal(effectiveCommission({ effectiveCalculatedTotal: null, calculatedTotal: -125 }), -125)
})
test('raw credit values preserve sign, decimals and do not add a currency conversion', () => {
  assert.equal(rawAmount(-1250.5, '₹'), '₹-1,250.50')
  assert.equal(rawAmount(0, '₹'), '₹0.00')
})
test('the GGR chart draws a line for each product still on, and Total GGR as the server sent it (owner 2026-12-10)', () => {
  const rows = ggrChartRows([{ date: '2026-09-21', sportsGGR: 10, casinoGGR: 20, matkaGGR: 30, totalGGR: 60 }], ['sports', 'matka'], (day) => `d:${day}`)
  assert.deepEqual(rows, [{ date: 'd:2026-09-21', 'Sports GGR': 10, 'Matka GGR': 30, 'Total GGR': 60 }])
  assert.deepEqual(ggrChartRows([{ date: '2026-09-21', totalGGR: 5 }], [], (day) => day), [{ date: '2026-09-21', 'Total GGR': 5 }])
})
