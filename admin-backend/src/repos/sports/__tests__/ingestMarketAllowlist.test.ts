import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  eventHasAnyAllowedProviderMarket,
  ingestMarketType,
  isAllowedIngestMarket,
  isAllowedIngestMarketName,
  normalizeIngestMarketName,
  storedMarketName,
} from '../ingestMarketAllowlist.js'

describe('storedMarketName (owner 2026-12-13: a bookmaker market is called "Bookmaker" everywhere)', () => {
  it('stores every bookmaker market as "Bookmaker", whatever the provider calls it', () => {
    assert.equal(storedMarketName('Bookmaker 0 Commission', 'bookmaker'), 'Bookmaker')
    assert.equal(storedMarketName('  bookmaker  ', 'bookmaker'), 'Bookmaker')
    assert.equal(storedMarketName('Bookmaker 0 Commission', ' Bookmaker '), 'Bookmaker')
  })

  it('keeps the provider name of every other market', () => {
    assert.equal(storedMarketName('Match Odds', 'match_odds'), 'Match Odds')
    assert.equal(storedMarketName('Match Odds'), 'Match Odds')
    assert.equal(storedMarketName('20 Over MLR', 'fancy'), '20 Over MLR')
  })
})

describe('isAllowedIngestMarketName', () => {
  it('allows Match Odds with case, trim, and internal whitespace', () => {
    assert.equal(isAllowedIngestMarketName('Match Odds'), true)
    assert.equal(isAllowedIngestMarketName('  match odds  '), true)
    assert.equal(isAllowedIngestMarketName('MATCH ODDS'), true)
  })

  it('rejects Completed Match, Tied Match, and other provider names', () => {
    assert.equal(isAllowedIngestMarketName('Completed Match'), false)
    assert.equal(isAllowedIngestMarketName('Tied Match'), false)
    assert.equal(isAllowedIngestMarketName('Match Odds Including Tie'), false)
    assert.equal(isAllowedIngestMarketName('To Win the Toss'), false)
    assert.equal(isAllowedIngestMarketName('1st Innings 10 Overs Line'), false)
    assert.equal(isAllowedIngestMarketName('1st Innings Runs'), false)
    assert.equal(isAllowedIngestMarketName('Nicholas Pooran Runs Line'), false)
  })

  it('normalizes internal whitespace for Match Odds', () => {
    assert.equal(normalizeIngestMarketName('Match   Odds'), 'match odds')
    assert.equal(isAllowedIngestMarketName('Match   Odds'), true)
  })
})

describe('eventHasAnyAllowedProviderMarket', () => {
  it('returns true when the list includes Match Odds', () => {
    assert.equal(
      eventHasAnyAllowedProviderMarket([
        { marketName: 'To Win the Toss' },
        { marketName: 'Match Odds' },
      ]),
      true
    )
  })

  it('returns false when there is no Match Odds (e.g. only Completed Match)', () => {
    assert.equal(
      eventHasAnyAllowedProviderMarket([
        { marketName: 'Completed Match' },
        { marketName: 'Tied Match' },
      ]),
      false
    )
  })

  it('returns false when none match', () => {
    assert.equal(
      eventHasAnyAllowedProviderMarket([{ marketName: 'Top Batter' }, { marketName: '1st Innings Runs' }]),
      false
    )
  })
})

// Shapes as GET /get-markets?event_id= returned them on 2026-12-04 (South Africa v Bangladesh).
const runners = [
  { selectionId: '47502600', runnerName: 'South Africa', sortPriority: 1 },
  { selectionId: '47502601', runnerName: 'Bangladesh', sortPriority: 2 },
]

describe('ingestMarketType (owner 2026-12-04: bookmaker markets must show)', () => {
  it('stores the feed bookmaker market as bookmaker', () => {
    assert.equal(ingestMarketType({ marketId: '43922572', marketName: 'Bookmaker 0 Commission', type: 'bookmaker', runners } as any), 'bookmaker')
    assert.equal(ingestMarketType({ marketName: '  BOOKMAKER  ', type: 'BookMaker', runners }), 'bookmaker')
  })

  it('keeps Match Odds as match_odds, with or without a provider type', () => {
    assert.equal(ingestMarketType({ marketName: 'Match Odds', type: 'match_odds', runners }), 'match_odds')
    assert.equal(ingestMarketType({ marketName: 'Match Odds', runners }), 'match_odds')
  })

  it('skips toss bookmakers, bookmaker-named markets of another type, and incomplete runner lists', () => {
    assert.equal(ingestMarketType({ marketName: 'Bookmaker Toss', type: 'bookmaker', runners }), null)
    assert.equal(ingestMarketType({ marketName: 'Bookmaker 0 Commission', type: 'match_odds', runners }), null)
    assert.equal(ingestMarketType({ marketName: 'Bookmaker 0 Commission', type: 'bookmaker', runners: [runners[0]] }), null)
    assert.equal(ingestMarketType({ marketName: 'Bookmaker 0 Commission', type: 'bookmaker', runners: [runners[0], { selectionId: '', runnerName: 'X' }] }), null)
    assert.equal(ingestMarketType({ marketName: 'Bookmaker 0 Commission', type: 'bookmaker' }), null)
    assert.equal(ingestMarketType({ marketName: 'Tied Match', type: 'match_odds', runners }), null)
    assert.equal(ingestMarketType(null), null)
  })
})

describe('isAllowedIngestMarket (upsert guard)', () => {
  it('checks the name against the type being stored', () => {
    assert.equal(isAllowedIngestMarket('Match Odds'), true)
    assert.equal(isAllowedIngestMarket('Match Odds', 'match_odds'), true)
    assert.equal(isAllowedIngestMarket('Bookmaker 0 Commission', 'bookmaker'), true)
    assert.equal(isAllowedIngestMarket('Bookmaker 0 Commission', 'match_odds'), false)
    assert.equal(isAllowedIngestMarket('Match Odds', 'bookmaker'), false)
    assert.equal(isAllowedIngestMarket('Bookmaker Toss', 'bookmaker'), false)
    assert.equal(isAllowedIngestMarket('Match Odds', 'fancy'), false)
  })
})
