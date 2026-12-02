import test from 'node:test'
import assert from 'node:assert/strict'
import { casinoRoundDetailProviderCode, getGmagProviderCodeForVendorName } from './casinoRoundDetail.js'

test('GMAG bets carry the vendor slug, else the name map; that is what Round Detail needs', () => {
  assert.equal(casinoRoundDetailProviderCode('gmagcasino', 'evog', 'Evolution Gaming'), 'evog')
  assert.equal(casinoRoundDetailProviderCode('gmagcasino', undefined, 'Pragmatic Play'), 'pt')
  assert.equal(casinoRoundDetailProviderCode('gmagcasino', null, null), null)
  assert.equal(getGmagProviderCodeForVendorName('Spribe'), 'spribe')
})

test('QTech and GAP bets carry no provider code, so the bets list shows no Round Detail for them', () => {
  assert.equal(casinoRoundDetailProviderCode('qtechcasino', 'qt-evolution-gaming', 'Evolution Gaming'), null)
  assert.equal(casinoRoundDetailProviderCode('gapcasino', 'evolution-gaming', 'Evolution Gaming'), null)
  assert.equal(casinoRoundDetailProviderCode(undefined, 'evog', 'Evolution Gaming'), null)
})
