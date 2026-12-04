import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { marketOddsRequest } from './marketOddsRequest.js'

const paths = { marketOddsPath: '/get-market-odds', bookmakerOddsPath: '/get-bookmakers' }

describe('marketOddsRequest', () => {
  it('reads Match Odds from the market-odds path by market code', () => {
    assert.deepEqual(marketOddsRequest({ marketType: 'exchange', marketCode: '1.266338200', eventCode: '36385842' }, paths),
      { path: '/get-market-odds', query: { market_ids: '1.266338200' } })
  })

  it('reads a bookmaker market from the bookmaker path with the provider event id (owner 2026-12-04)', () => {
    assert.deepEqual(marketOddsRequest({ marketType: 'bookmaker', marketCode: '43922572', eventCode: '36385842' }, paths),
      { path: '/get-bookmakers', query: { event_id: '36385842', market_ids: '43922572' } })
  })

  it('gives no request without a market code, a bookmaker event id, or a configured path', () => {
    assert.equal(marketOddsRequest({ marketType: 'exchange', marketCode: '' }, paths), null)
    assert.equal(marketOddsRequest({ marketType: 'bookmaker', marketCode: '43922572', eventCode: null }, paths), null)
    assert.equal(marketOddsRequest({ marketType: 'bookmaker', marketCode: '43922572', eventCode: '36385842' }, { ...paths, bookmakerOddsPath: '' }), null)
    assert.equal(marketOddsRequest({ marketType: 'exchange', marketCode: '1.266338200' }, { ...paths, marketOddsPath: '' }), null)
  })
})
