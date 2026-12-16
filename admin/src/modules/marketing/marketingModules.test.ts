import assert from 'node:assert/strict'
import { describe, test } from 'vitest'
import { bonusTypeOptionsOn, bundlesOfProductsOn, bundlesOn, casinoBundlesOn, losingOptionsOn, productOptionsOn, signupOptionsOn } from './marketingModules'

describe('marketing options follow the modules switched off (owner 2026-12-10)', () => {
  const domains = [{ value: '' }, { value: 'global' }, { value: 'sports' }, { value: 'casino' }, { value: 'matka' }]
  test('a product that is off is no domain choice; All and Global stay', () => {
    assert.deepEqual(productOptionsOn(domains, ['casino', 'agents']).map((o) => o.value), ['', 'global', 'sports', 'matka'])
    assert.deepEqual(productOptionsOn(domains, []).map((o) => o.value), ['', 'global', 'sports', 'casino', 'matka'])
  })
  test('a held value stays offered so an existing campaign still shows it', () => {
    assert.deepEqual(productOptionsOn(domains, ['casino'], 'casino').map((o) => o.value), ['', 'global', 'sports', 'casino', 'matka'])
  })
  test('Signup needs registration and Referral deposit referrals, unless the campaign already is one', () => {
    const types = [{ value: 'deposit' }, { value: 'signup' }, { value: 'referral_deposit' }]
    assert.deepEqual(bonusTypeOptionsOn(types, ['registration']).map((o) => o.value), ['deposit', 'referral_deposit'])
    assert.deepEqual(bonusTypeOptionsOn(types, ['referrals']).map((o) => o.value), ['deposit', 'signup'])
    assert.deepEqual(bonusTypeOptionsOn(types, ['registration'], 'signup').map((o) => o.value), ['deposit', 'signup', 'referral_deposit'])
  })
  test('the Signup CPA referral rule needs registration, unless already chosen', () => {
    const rules = [{ value: 'SIGNUP_CPA' }, { value: 'FIRST_DEPOSIT_PCT' }]
    assert.deepEqual(signupOptionsOn(rules, ['registration']).map((o) => o.value), ['FIRST_DEPOSIT_PCT'])
    assert.deepEqual(signupOptionsOn(rules, ['registration'], ['SIGNUP_CPA']).map((o) => o.value), ['SIGNUP_CPA', 'FIRST_DEPOSIT_PCT'])
    assert.deepEqual(signupOptionsOn(rules, []).map((o) => o.value), ['SIGNUP_CPA', 'FIRST_DEPOSIT_PCT'])
  })
  test('Casino losing needs casino, Sports losing sports, Total losing both; a held type stays (owner 2026-12-14)', () => {
    const types = [{ value: 'SIGNUP_CPA' }, { value: 'CASINO_LOSING' }, { value: 'SPORTS_LOSING' }, { value: 'TOTAL_LOSING' }]
    assert.deepEqual(losingOptionsOn(types, ['casino']).map((o) => o.value), ['SIGNUP_CPA', 'SPORTS_LOSING'])
    assert.deepEqual(losingOptionsOn(types, ['sports']).map((o) => o.value), ['SIGNUP_CPA', 'CASINO_LOSING'])
    assert.deepEqual(losingOptionsOn(types, ['casino'], ['TOTAL_LOSING']).map((o) => o.value), ['SIGNUP_CPA', 'SPORTS_LOSING', 'TOTAL_LOSING'])
    assert.deepEqual(losingOptionsOn(types, []).map((o) => o.value), ['SIGNUP_CPA', 'CASINO_LOSING', 'SPORTS_LOSING', 'TOTAL_LOSING'])
  })
  test('casino game bundles need casino and bonuses', () => {
    assert.equal(casinoBundlesOn([]), true)
    assert.equal(casinoBundlesOn(['casino']), false)
    assert.equal(casinoBundlesOn(['bonuses']), false)
    assert.equal(casinoBundlesOn(['matka']), true)
  })
  test('the Bundles pages need bonuses and any product, not casino alone', () => {
    assert.equal(bundlesOn([]), true)
    assert.equal(bundlesOn(['casino']), true, 'casino off leaves the sports and matka bundles')
    assert.equal(bundlesOn(['casino', 'matka']), true)
    assert.equal(bundlesOn(['sports', 'casino', 'matka']), false)
    assert.equal(bundlesOn(['bonuses']), false)
  })
  test('a bundle of a product that is off is not listed', () => {
    const bundles = [{ id: '1', domain: 'casino' }, { id: '2', domain: 'MATKA' }, { id: '3', domain: 'sports' }]
    assert.deepEqual(bundlesOfProductsOn(bundles, ['casino', 'matka']).map((b) => b.id), ['3'])
    assert.deepEqual(bundlesOfProductsOn(bundles, []).map((b) => b.id), ['1', '2', '3'])
  })
})
