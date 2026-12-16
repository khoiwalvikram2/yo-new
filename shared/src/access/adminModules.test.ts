import test from 'node:test'
import assert from 'node:assert/strict'
import {
  allowedDomainsOn,
  isBlockedByModulesOff,
  isDomainInModules,
  moduleOfDomain,
  modulesOffFrom,
  modulesOffIn,
  MODULES_OFF_DOMAIN,
  productsOn,
  withModulesOff,
} from './adminModules.js'

test('a missing or null switch counts as on; only an explicit false turns a module off', () => {
  assert.deepEqual(modulesOffFrom(null), [])
  assert.deepEqual(modulesOffFrom({}), [])
  assert.deepEqual(modulesOffFrom({ sportsEnabled: null, casinoEnabled: true }), [])
  assert.deepEqual(
    modulesOffFrom({ matkaEnabled: false, agentsEnabled: false, registerEnabled: false }),
    ['matka', 'agents', 'registration'],
  )
})

test('a module owns its domain and everything below it, never a look-alike prefix', () => {
  assert.equal(isDomainInModules('sports', ['sports']), true)
  assert.equal(isDomainInModules('sports.events', ['sports']), true)
  assert.equal(isDomainInModules('reporting.sports', ['sports']), true)
  assert.equal(isDomainInModules('sports-exchange', ['sports']), false)
  assert.equal(isDomainInModules('reporting', ['sports']), false)
  assert.equal(isDomainInModules('reporting.pnl', ['sports', 'casino', 'matka']), false)
  assert.equal(isDomainInModules('matka.worli', ['matka']), true)
  assert.equal(isDomainInModules('worli', ['matka']), true)
  assert.equal(isDomainInModules('players.bonuses', ['bonuses']), true)
  assert.equal(isDomainInModules('players.profile', ['bonuses', 'referrals', 'agents']), false)
  assert.equal(isDomainInModules('players.referral-bonus', ['referrals']), true)
  assert.equal(isDomainInModules('settlements.center', ['agents']), true)
  assert.equal(isDomainInModules('referrals.settlements', ['agents']), false)
  assert.equal(isDomainInModules('casino.bets', []), false)
})

test('moduleOfDomain names the owner', () => {
  assert.equal(moduleOfDomain('casino.bets'), 'casino')
  assert.equal(moduleOfDomain('reporting.agents-performance'), 'agents')
  assert.equal(moduleOfDomain('players.specialBonus'), 'bonuses')
  assert.equal(moduleOfDomain('players.ledger'), null)
})

test('the marker travels inside the permission list and is replaced, not stacked', () => {
  const perms = [{ domain: 'sports', actions: ['read'] }]
  assert.deepEqual(withModulesOff(perms, []), perms)
  const marked = withModulesOff(perms, ['casino'])
  assert.deepEqual(modulesOffIn(marked), ['casino'])
  const again = withModulesOff(marked, ['matka', 'bonuses'])
  assert.equal(again.filter((p) => p.domain === MODULES_OFF_DOMAIN).length, 1)
  assert.deepEqual(modulesOffIn(again), ['matka', 'bonuses'])
  assert.deepEqual(withModulesOff(again, []), perms)
})

test('only known module names in the marker count', () => {
  assert.deepEqual(modulesOffIn([{ domain: MODULES_OFF_DOMAIN, actions: ['casino', '*', 'all'] }]), ['casino'])
  assert.deepEqual(modulesOffIn(undefined), [])
})

test('isBlockedByModulesOff reads the marker', () => {
  const perms = withModulesOff([{ domain: 'all', actions: ['*'] }], ['casino'])
  assert.equal(isBlockedByModulesOff(perms, 'casino.bets'), true)
  assert.equal(isBlockedByModulesOff(perms, 'sports.bets'), false)
  assert.equal(isBlockedByModulesOff([{ domain: 'casino', actions: ['*'] }], 'casino.bets'), false)
})

test('products and agent domains drop what is off', () => {
  assert.deepEqual(productsOn([]), ['sports', 'casino', 'matka'])
  assert.deepEqual(productsOn(['casino', 'bonuses']), ['sports', 'matka'])
  assert.deepEqual(allowedDomainsOn(['sports', 'casino', 'matka'], ['matka']), ['sports', 'casino'])
  assert.deepEqual(allowedDomainsOn(['SPORTS', 'Casino'], ['casino']), ['SPORTS'])
  assert.deepEqual(allowedDomainsOn(null, ['matka']), [])
})
