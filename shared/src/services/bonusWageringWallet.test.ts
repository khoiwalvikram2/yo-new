/**
 * Wagering Wallet for Roll Over bonuses (owner approved 2026-12-12): which campaigns may count main (cash) wallet
 * stakes, and how a campaign's create / update input resolves to the value stored.
 *
 *  - 'main' is allowed only for distributionType roll_over campaigns of type deposit or daily_first_deposit. Every
 *    other type and every other distribution type is always 'bonus'.
 *  - An explicit 'main' that is not allowed is refused with a clear message; a missing value means 'bonus' on create
 *    and "keep what is stored" on update, except that a stored 'main' falls back to 'bonus' when the update makes the
 *    campaign one that cannot have it (the client sent no 'main', so nothing it asked for is refused).
 *  - A card's null wagering_wallet (every card made before migration 0026) is 'bonus'.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  MAIN_WAGERING_WALLET_NOT_ALLOWED_MESSAGE,
  cardWageringWallet,
  mainWageringWalletAllowed,
  resolveCampaignWageringWallet,
} from './bonusWageringWallet.js'

describe('which campaigns may use the main wallet', () => {
  test('roll_over deposit and daily_first_deposit only', () => {
    assert.equal(mainWageringWalletAllowed('deposit', 'roll_over'), true)
    assert.equal(mainWageringWalletAllowed('daily_first_deposit', 'roll_over'), true)
  })

  test('every other type, and every other distribution type, is bonus only', () => {
    for (const type of ['direct_amount', 'special', 'losing_bonus', 'signup', 'referral_deposit', 'direct_freebet', 'reload']) {
      assert.equal(mainWageringWalletAllowed(type, 'roll_over'), false, type)
    }
    for (const dist of ['instant_cash', 'instant_otp', null, undefined]) {
      assert.equal(mainWageringWalletAllowed('deposit', dist), false, String(dist))
      assert.equal(mainWageringWalletAllowed('daily_first_deposit', dist), false, String(dist))
    }
  })
})

describe('a card\'s wagering wallet', () => {
  test('null, undefined, unknown and bonus are bonus; main is main', () => {
    for (const v of [null, undefined, '', 'bonus', 'x']) assert.equal(cardWageringWallet(v), 'bonus', String(v))
    assert.equal(cardWageringWallet('main'), 'main')
  })
})

describe('resolving a campaign\'s wagering wallet', () => {
  test('create: missing means bonus; main is kept where allowed', () => {
    assert.equal(resolveCampaignWageringWallet({ type: 'deposit', distributionType: 'roll_over' }), 'bonus')
    assert.equal(resolveCampaignWageringWallet({ requested: 'bonus', type: 'deposit', distributionType: 'roll_over' }), 'bonus')
    assert.equal(resolveCampaignWageringWallet({ requested: 'main', type: 'deposit', distributionType: 'roll_over' }), 'main')
    assert.equal(resolveCampaignWageringWallet({ requested: 'main', type: 'daily_first_deposit', distributionType: 'roll_over' }), 'main')
  })

  test('create: an explicit main that is not allowed is refused', () => {
    for (const [type, dist] of [['losing_bonus', 'roll_over'], ['special', 'roll_over'], ['direct_amount', 'roll_over'], ['deposit', 'instant_cash'], ['deposit', undefined]] as const) {
      assert.throws(
        () => resolveCampaignWageringWallet({ requested: 'main', type, distributionType: dist }),
        { message: MAIN_WAGERING_WALLET_NOT_ALLOWED_MESSAGE },
        `${type}/${String(dist)}`,
      )
    }
  })

  test('update: missing keeps the stored value while it is still allowed', () => {
    assert.equal(resolveCampaignWageringWallet({ type: 'deposit', distributionType: 'roll_over', stored: 'main' }), 'main')
    assert.equal(resolveCampaignWageringWallet({ type: 'deposit', distributionType: 'roll_over', stored: 'bonus' }), 'bonus')
  })

  test('update: a stored main falls back to bonus when the campaign can no longer have it', () => {
    assert.equal(resolveCampaignWageringWallet({ type: 'deposit', distributionType: 'instant_cash', stored: 'main' }), 'bonus')
    assert.equal(resolveCampaignWageringWallet({ type: 'special', distributionType: 'roll_over', stored: 'main' }), 'bonus')
  })

  test('the refusal names what is allowed', () => {
    assert.match(MAIN_WAGERING_WALLET_NOT_ALLOWED_MESSAGE, /Roll Over/)
    assert.match(MAIN_WAGERING_WALLET_NOT_ALLOWED_MESSAGE, /Deposit/)
  })
})
