import test from 'node:test'
import assert from 'node:assert/strict'
import { mapPgaGame, pgaExternalId, pgaGameCodeFromExternalId, pgaMainCategory, pgaVendorSlug, pickPgaRtp, readPgaCatalogueFile, readPgaProviders } from './pgaCatalogue.js'

const providers = readPgaProviders([
  { providerId: 'btgaming', name: 'BT Gaming' },
  { providerId: 'ppa', name: 'Pragmatic Play Asia' },
  { name: 'no id' },
])
const opts = { currency: 'INR', country: 'IN', now: new Date('2026-12-05T00:00:00.000Z') }

// A real row from the staging /games answer.
const fivePk = {
  gameCode: 'bt_5PK', name: '5PK', nameZh: null, nameKo: null, nameJa: null, providerId: 'btgaming', gameType: 'arcade',
  devices: ['desktop', 'mobile'], currencies: ['INR'], countryBlocks: [], rtp: null, freegame: false, freespin: false,
  buyFeature: false, hasJackpot: false, releaseAt: null,
  thumbnailUrl: 'https://pgame-images.s3.ap-southeast-2.amazonaws.com/bo-icons/btgaming/5pk.png',
}

test('a /games row becomes a casino_games row under its own pga- vendor', () => {
  const row = mapPgaGame(fivePk, providers, opts)
  assert.ok(!('error' in row) && !('skip' in row))
  assert.equal(row.externalId, 'pga_bt_5PK')
  assert.equal(row.name, '5PK')
  assert.equal(row.slug, '5pk')
  assert.equal(row.vendorSlug, 'pga-btgaming')
  assert.equal(row.vendorName, 'BT Gaming')
  assert.equal(row.mainCategory, 'casino')
  assert.equal(row.thumbnailUrl, fivePk.thumbnailUrl)
  assert.equal(row.rtp, null)
  assert.equal((row.features as { gameType: string }).gameType, 'arcade', 'the admin category mapper reads features.gameType')
})

test('game types map onto the three tabs; anything unrecognised is casino', () => {
  assert.deepEqual(pgaMainCategory('slots'), { main: 'slots', known: true })
  assert.deepEqual(pgaMainCategory('live'), { main: 'live_casino', known: true })
  for (const t of ['table', 'fish', 'crash', 'instant', 'arcade', 'bingo', 'lotto', 'virtual', 'sports', 'unknown']) {
    assert.equal(pgaMainCategory(t).main, 'casino', t)
  }
  assert.deepEqual(pgaMainCategory('brand-new-type'), { main: 'casino', known: false })
  assert.deepEqual(pgaMainCategory(null), { main: 'casino', known: false })
})

test('games the site cannot open for GW players are skipped with a reason', () => {
  assert.deepEqual(mapPgaGame({ ...fivePk, providerId: 'ppa', countryBlocks: ['AU', 'IN'] }, providers, opts), { skip: 'country', externalId: 'pga_bt_5PK' })
  assert.deepEqual(mapPgaGame({ ...fivePk, currencies: ['USD'] }, providers, opts), { skip: 'currency', externalId: 'pga_bt_5PK' })
  assert.deepEqual(mapPgaGame({ ...fivePk, releaseAt: '2027-01-01T00:00:00.000Z' }, providers, opts), { skip: 'unreleased', externalId: 'pga_bt_5PK' })
  // §3.1: sports providers launch through a client SDK (launchType "sdk") the player sites do not have.
  assert.deepEqual(mapPgaGame({ ...fivePk, gameType: 'sports' }, providers, opts), { skip: 'sports', externalId: 'pga_bt_5PK' })
  const released = mapPgaGame({ ...fivePk, releaseAt: '2026-11-13T00:00:00.000Z' }, providers, opts)
  assert.ok(!('skip' in released), 'a past release time is listed')
  const otherCountry = mapPgaGame({ ...fivePk, countryBlocks: ['IN'] }, providers, { ...opts, country: 'BD' })
  assert.ok(!('skip' in otherCountry), 'the block is checked against the configured launch country')
})

test('rows without the fields GW needs are rejected', () => {
  assert.ok('error' in mapPgaGame({ ...fivePk, gameCode: '' }, providers, opts))
  assert.ok('error' in mapPgaGame({ ...fivePk, name: null }, providers, opts))
  assert.ok('error' in mapPgaGame({ ...fivePk, providerId: undefined }, providers, opts))
  assert.ok('error' in mapPgaGame({ ...fivePk, gameCode: 'x'.repeat(125) }, providers, opts))
})

test('an unknown provider keeps its id as the vendor name', () => {
  const row = mapPgaGame({ ...fivePk, providerId: 'tk' }, providers, opts)
  assert.ok(!('error' in row) && !('skip' in row))
  assert.equal(row.vendorName, 'tk')
  assert.equal(row.vendorSlug, 'pga-tk')
})

test('helpers: vendor slug, rtp, catalogue file', () => {
  assert.equal(pgaVendorSlug('hacksawasia'), 'pga-hacksawasia')
  assert.equal(pgaVendorSlug('!!'), null)
  assert.equal(pickPgaRtp('96.50'), '96.50')
  assert.equal(pickPgaRtp('97%-98%'), null, 'a range is not a single value')
  assert.equal(pickPgaRtp(null), null)
  assert.equal(pickPgaRtp('120'), null)
  assert.equal(readPgaCatalogueFile([fivePk]).games.length, 1)
  assert.equal(readPgaCatalogueFile({ games: [fivePk], providers: [{ providerId: 'btgaming' }] }).providers.length, 1)
  assert.equal(readPgaCatalogueFile({ rows: [fivePk] }).games.length, 1)
  assert.throws(() => readPgaCatalogueFile({ nope: 1 }))
})

test('PGA game codes are stored with the pga_ prefix and read back without it', () => {
  // 'jili_7up7down' is also a GMAG external_id: unprefixed, an external_id-only lookup could pick either.
  assert.equal(pgaExternalId('jili_7up7down'), 'pga_jili_7up7down')
  assert.equal(pgaGameCodeFromExternalId('pga_jili_7up7down'), 'jili_7up7down')
  assert.equal(pgaGameCodeFromExternalId('jili_7up7down'), null)
  assert.equal(pgaGameCodeFromExternalId('pga_'), null)
  const max = mapPgaGame({ ...fivePk, gameCode: 'x'.repeat(124) }, providers, opts)
  assert.ok(!('error' in max) && !('skip' in max) && max.externalId.length === 128)
})

test('vendor names keep only their Latin part', () => {
  const names = readPgaProviders([
    { providerId: 'v8', name: 'V8 棋牌' },
    { providerId: 'ky', name: '开元棋牌' },
    { providerId: 'hc', name: 'GB / Goldenbay' },
  ])
  assert.equal(names.get('v8'), 'V8')
  assert.equal(names.get('ky'), 'ky')
  assert.equal(names.get('hc'), 'GB / Goldenbay')
})
