import assert from 'node:assert/strict'
import { describe, test } from 'vitest'
import { formatBookmakerRate, formatDecimalOdds, formatOddsForMarket, isBookmakerMarketType } from './formatOdds'

describe('odds text', () => {
  test('a bookmaker rate is (price - 1) x 100, whole when it can be, never padded (owner 2026-12-16, as gw shows it)', () => {
    assert.equal(formatBookmakerRate(2.92), '192')
    assert.equal(formatBookmakerRate(3.08), '208')
    assert.equal(formatBookmakerRate(1.48), '48')
    assert.equal(formatBookmakerRate(1.52), '52')
    assert.equal(formatBookmakerRate(1.335), '33.5')
    assert.equal(formatBookmakerRate(3.85), '285')
    assert.equal(formatBookmakerRate(1.3), '30')
    assert.equal(formatBookmakerRate('2.92'), '192')
  })
  test('a bookmaker price that is missing or not above 1 has no rate', () => {
    for (const price of [1, 0, -2, null, undefined, '', 'abc', Number.NaN]) assert.equal(formatBookmakerRate(price), '-', String(price))
  })
  test('decimal odds keep two decimals, as the exchange tiles print them', () => {
    assert.equal(formatDecimalOdds(2), '2.00')
    assert.equal(formatDecimalOdds('1.5'), '1.50')
    assert.equal(formatDecimalOdds(null), '-')
  })
  test('the market type picks the text: bookmaker a rate, everything else decimal odds', () => {
    assert.equal(isBookmakerMarketType(' Bookmaker '), true)
    assert.equal(isBookmakerMarketType('exchange'), false)
    assert.equal(isBookmakerMarketType(undefined), false)
    assert.equal(formatOddsForMarket(2.92, 'bookmaker'), '192')
    assert.equal(formatOddsForMarket(2.92, 'exchange'), '2.92')
    assert.equal(formatOddsForMarket(2.2, undefined), '2.20')
  })
})
