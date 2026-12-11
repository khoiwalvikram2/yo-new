import assert from 'node:assert/strict'
import { describe, test } from 'vitest'
import { bonusTypeOptionsOn, casinoBundlesOn, productOptionsOn, signupOptionsOn } from './marketingModules'

describe('marketing options follow the modules switched off (owner 2026-12-10)', () => {
  const domains = [{ value: '' }, { value: 'global' }, { value: 'sports' }, { value: 'casino' }, { value: 'matka' }]
  test('a product that is off is no domain choice; All and Global stay', () => {
    assert.deepEqual(productOptionsOn(domains, ['casino', 'agents']).map((o) => o.value), ['', 'global', 'sports', 'matka'])
    assert.deepEqual(productOptionsOn(domains, []).map((o) => o.value), ['', 'global', 'sports', 'casino', 'matka'])
  })
  test('a held value stays offered so an existing campaign still shows it', () => {
    assert.deepEqual(productOptionsOn(domains, ['casino'], 'casino').map((o) => o.value), ['', 'global', 'sports', 'casino', 'matka'])
  })
  test('Signup needs registration and Referral Deposit referrals, unless the campaign already is one', () => {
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
  test('casino game bundles need casino and bonuses', () => {
    assert.equal(casinoBundlesOn([]), true)
    assert.equal(casinoBundlesOn(['casino']), false)
    assert.equal(casinoBundlesOn(['bonuses']), false)
    assert.equal(casinoBundlesOn(['matka']), true)
  })
})
