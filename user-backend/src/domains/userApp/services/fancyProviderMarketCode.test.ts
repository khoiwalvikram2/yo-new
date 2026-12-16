import assert from 'node:assert/strict'
import test from 'node:test'
import {
  FANCY_PROVIDER_CODE_MAX,
  fancyMarketCodeFor,
  normalizeFancyProviderCode,
  pickFancyProviderMarketCode,
} from './fancyProviderMarketCode.js'

test('normalizeFancyProviderCode accepts the gateway fancy line ids, trimmed', () => {
  // Real /get-fancy-markets ids (2026-12-13): catalogue marketIds are digits.
  assert.equal(normalizeFancyProviderCode('3410357'), '3410357')
  assert.equal(normalizeFancyProviderCode(' 43927334 '), '43927334')
  assert.equal(normalizeFancyProviderCode('1.251441372'), '1.251441372')
  assert.equal(normalizeFancyProviderCode('a-Z_0.9:x'), 'a-Z_0.9:x')
  assert.equal(normalizeFancyProviderCode(43927334), '43927334', 'a whole number id is kept as its digits')
  assert.equal(normalizeFancyProviderCode('x'.repeat(FANCY_PROVIDER_CODE_MAX)), 'x'.repeat(64))
})

test('normalizeFancyProviderCode refuses anything that is not a plain id of at most 64 characters', () => {
  for (const bad of [
    '', '   ', 'x'.repeat(65),
    '167-6 over runs MID', // an older provider's line label: spaces
    'Fall of 1st wkt WI W(IRE W vs WI W)adv',
    '3410357/1', '<b>1</b>', "1' OR '1'='1", '1\n2', 'ünï',
    null, undefined, true, {}, [], ['3410357'],
    -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 2,
  ]) {
    assert.equal(normalizeFancyProviderCode(bad), null, `refused: ${JSON.stringify(bad)}`)
  }
})

test('fancyMarketCodeFor builds the same market_code as rows already in the database', () => {
  // market_code / selection_code / event uuid prefix of real local rows: the format must not change.
  assert.equal(fancyMarketCodeFor('3332086', 'e7e23534-0000-0000-0000-000000000000'), 'f-e7e23534-3332086')
  assert.equal(fancyMarketCodeFor('167-6 over runs MID', '6f9b95f3-0000-0000-0000-000000000000'), 'f-6f9b95f3-167-6-over-runs-mid')
  assert.equal(
    fancyMarketCodeFor('17-Fall of 1st wkt WI W(IRE W vs WI W)adv', '741e47fd-0000-0000-0000-000000000000'),
    'f-741e47fd-17-fall-of-1st-wkt-wi-wire-w-vs-wi-wadv',
  )
  assert.equal(fancyMarketCodeFor('  -1.251441372-  ', 'abcdef12-x'), 'f-abcdef12-1251441372')
  assert.equal(fancyMarketCodeFor('x'.repeat(80), 'abcdef12-x'), 'f-abcdef12-' + 'x'.repeat(50))
  assert.equal(fancyMarketCodeFor('(*)', 'abcdef12-x'), '', 'nothing left after sanitizing')
})

const eventId = 'e7e23534-1111-2222-3333-444444444444'

test('pickFancyProviderMarketCode keeps the selection id when the live line matched by that id', () => {
  assert.equal(
    pickFancyProviderMarketCode({ selectionId: '3410357', liveLineId: '3410357', marketCode: 'f-e7e23534-3410357', eventId }),
    '3410357',
  )
  assert.equal(
    pickFancyProviderMarketCode({ selectionId: ' 3410357', liveLineId: 3410357, marketCode: 'f-e7e23534-3410357', eventId }),
    '3410357',
    'a numeric live id and a padded selection id still match',
  )
})

test('pickFancyProviderMarketCode gives null unless the id is proven and the market row is keyed by it', () => {
  const base = { selectionId: '3410357', liveLineId: '3410357', marketCode: 'f-e7e23534-3410357', eventId }
  // The live line matched by NAME (another line's id was sent): the price came from a different line.
  assert.equal(pickFancyProviderMarketCode({ ...base, liveLineId: '3410358' }), null)
  assert.equal(pickFancyProviderMarketCode({ ...base, liveLineId: undefined }), null)
  assert.equal(pickFancyProviderMarketCode({ ...base, liveLineId: '' }), null)
  // The market was found by its uuid and belongs to another line.
  assert.equal(pickFancyProviderMarketCode({ ...base, marketCode: 'f-e7e23534-3410364' }), null)
  // The market belongs to another event (event prefix differs).
  assert.equal(pickFancyProviderMarketCode({ ...base, eventId: 'aaaaaaaa-1111-2222-3333-444444444444' }), null)
  assert.equal(pickFancyProviderMarketCode({ ...base, marketCode: null }), null)
  // Not a plain id, even when the live line and market agree with it.
  assert.equal(
    pickFancyProviderMarketCode({ selectionId: '167-6 over runs MID', liveLineId: '167-6 over runs MID', marketCode: 'f-e7e23534-167-6-over-runs-mid', eventId }),
    null,
  )
  assert.equal(pickFancyProviderMarketCode({ ...base, selectionId: '' }), null)
})
