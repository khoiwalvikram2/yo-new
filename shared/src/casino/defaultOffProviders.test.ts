import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_OFF_CASINO_PROVIDER_KEYS,
  defaultOffProviderRows,
  isDefaultOffCasinoProvider,
  tenantsMissingProviderSetting,
} from './defaultOffProviders.js'

test('QTech and PGA are the default-off providers; GAP and GMAG are not', () => {
  assert.deepEqual([...DEFAULT_OFF_CASINO_PROVIDER_KEYS], ['qtechcasino', 'pgacasino'])
  assert.equal(isDefaultOffCasinoProvider('qtechcasino'), true)
  assert.equal(isDefaultOffCasinoProvider(' QTechCasino '), true)
  assert.equal(isDefaultOffCasinoProvider('pgacasino'), true)
  for (const key of ['gapcasino', 'gmagcasino', '', null, undefined]) {
    assert.equal(isDefaultOffCasinoProvider(key), false, String(key))
  }
})

test('a new whitelabel gets one enabled=false row per default-off provider that exists, and nothing else', () => {
  const providers = [{ id: 1, key: 'gmagcasino' }, { id: 2, key: 'gapcasino' }, { id: 7, key: 'qtechcasino' }]
  assert.deepEqual(defaultOffProviderRows('brand-x', providers), [{ tenantId: 'brand-x', providerId: 7, enabled: false }])
  assert.deepEqual(defaultOffProviderRows('brand-x', [...providers, { id: 9, key: 'pgacasino' }]), [
    { tenantId: 'brand-x', providerId: 7, enabled: false },
    { tenantId: 'brand-x', providerId: 9, enabled: false },
  ])
  assert.deepEqual(defaultOffProviderRows('brand-x', providers.slice(0, 2)), [], 'no QTech provider yet: no row; the sync adds it later')
  assert.deepEqual(defaultOffProviderRows('brand-x', []), [])
})

test('existing whitelabels: only tenants with no row at all are switched off; a row of either value is kept', () => {
  // grandwinn enabled QTech, kondareddi switched it off explicitly; default and newbrand never chose.
  const missing = tenantsMissingProviderSetting(['default', 'grandwinn', 'kondareddi', 'newbrand', 'default'], ['grandwinn', 'kondareddi'])
  assert.deepEqual(missing, ['default', 'newbrand'])
  assert.deepEqual(tenantsMissingProviderSetting(['a'], ['a']), [])
  assert.deepEqual(tenantsMissingProviderSetting([], ['a']), [])
})
