import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildQtechGameSlug,
  mapQtechGame,
  pickQtechRtp,
  pickQtechThumbnail,
  qtechMainCategory,
  qtechVendorSlug,
  readQtechCatalogueFile,
  readQtechCategory,
  resolveQtechNextUrl,
} from './qtechCatalogue.js'

test('category path: the middle segment decides the tab', () => {
  assert.equal(qtechMainCategory('CASINO/SLOT/5REEL'), 'slots')
  assert.equal(qtechMainCategory('CASINO/LIVECASINO/ROULETTE'), 'live_casino')
  assert.equal(qtechMainCategory('CASINO/GAME_SHOW/WHEEL'), 'live_casino')
  for (const type of ['TABLEGAME', 'VIDEOPOKER', 'CRASH', 'INSTANTWIN', 'SCRATCHCARD', 'LOTTERY', 'BINGO', 'VIRTUAL_SPORTS']) {
    assert.equal(qtechMainCategory(`CASINO/${type}/X`), 'casino', type)
  }
})

test('category path: LIVECASINO as the channel is live, case and spacing do not matter, one segment is the type', () => {
  assert.equal(qtechMainCategory('LIVECASINO/ROULETTE/EURO'), 'live_casino')
  assert.equal(qtechMainCategory(' casino / slot / 3reel '), 'slots')
  assert.equal(qtechMainCategory('SLOT'), 'slots')
  assert.equal(qtechMainCategory('GAME_SHOW'), 'live_casino')
})

test('category path: unknown or missing types go to casino and are flagged for the report', () => {
  assert.deepEqual(readQtechCategory('CASINO/FISHING/X'), { type: 'FISHING', main: 'casino', known: false })
  assert.deepEqual(readQtechCategory(undefined), { type: null, main: 'casino', known: false })
  assert.deepEqual(readQtechCategory(''), { type: null, main: 'casino', known: false })
  assert.deepEqual(readQtechCategory({ path: 'CASINO/SLOT' }), { type: null, main: 'casino', known: false })
  assert.equal(readQtechCategory('CASINO/SLOT/5REEL').known, true)
})

test('thumbnail: logo-square, then logo-round, then banner, then any image', () => {
  const sq = { type: 'logo-square', url: 'https://img/sq.png' }
  const rd = { type: 'logo-round', url: 'https://img/rd.png' }
  const bn = { type: 'banner', url: 'https://img/bn.png' }
  const other = { type: 'background', url: 'https://img/bg.png' }
  assert.equal(pickQtechThumbnail([bn, rd, sq]), sq.url)
  assert.equal(pickQtechThumbnail([bn, rd]), rd.url)
  assert.equal(pickQtechThumbnail([other, bn]), bn.url)
  assert.equal(pickQtechThumbnail([other]), other.url)
  assert.equal(pickQtechThumbnail([{ type: 'LOGO-SQUARE', url: 'https://img/upper.png' }]), 'https://img/upper.png')
})

test('thumbnail: an empty, missing or over-long url is skipped, never stored', () => {
  assert.equal(pickQtechThumbnail([{ type: 'logo-square', url: '' }, { type: 'banner', url: 'https://img/bn.png' }]), 'https://img/bn.png')
  assert.equal(pickQtechThumbnail([{ type: 'logo-square', url: 'https://x/' + 'a'.repeat(1000) }]), null)
  assert.equal(pickQtechThumbnail(undefined), null)
  assert.equal(pickQtechThumbnail('https://img/x.png'), null)
  assert.equal(pickQtechThumbnail([null, 3, { type: 'logo-round' }]), null)
})

test('rtp: kept as a 2-decimal string only when 0 < rtp <= 100', () => {
  assert.equal(pickQtechRtp(96.5), '96.50')
  assert.equal(pickQtechRtp('97.123'), '97.12')
  assert.equal(pickQtechRtp('96%'), '96.00')
  assert.equal(pickQtechRtp(100), '100.00')
  for (const bad of [0, -1, 100.01, 9650, 'abc', '', null, undefined, { value: 96 }]) {
    assert.equal(pickQtechRtp(bad), null, String(bad))
  }
})

test('vendor slug: qt- prefix so QTech never lands on a GMAG (short code) or GAP (kebab name) vendor row', () => {
  assert.equal(qtechVendorSlug('Evolution Gaming'), 'qt-evolution-gaming')
  assert.equal(qtechVendorSlug("Play'n GO"), 'qt-play-n-go')
  assert.equal(qtechVendorSlug('  BGaming  '), 'qt-bgaming')
  assert.notEqual(qtechVendorSlug('BGaming'), 'bgaming', 'GMAG stores BGaming under the slug bgaming')
  assert.equal(qtechVendorSlug('!!!'), null)
  assert.equal(qtechVendorSlug(''), null)
  const long = qtechVendorSlug('x'.repeat(300))!
  assert.ok(long.length <= 160 && long.startsWith('qt-'))
})

test('next link: absolute, rooted, rooted under a base path, relative, and none', () => {
  const links = (href: string) => [{ rel: 'self', href: '/v2/games?size=1000' }, { rel: 'next', href }]
  assert.equal(resolveQtechNextUrl('https://api.qt.test', links('https://other.qt.test/v2/games?cursor=abc')), 'https://other.qt.test/v2/games?cursor=abc')
  assert.equal(resolveQtechNextUrl('https://api.qt.test/', links('/v2/games?size=1000&cursor=abc')), 'https://api.qt.test/v2/games?size=1000&cursor=abc')
  assert.equal(resolveQtechNextUrl('https://api.qt.test/qt', links('/v2/games?cursor=abc')), 'https://api.qt.test/qt/v2/games?cursor=abc')
  assert.equal(resolveQtechNextUrl('https://api.qt.test/qt', links('/qt/v2/games?cursor=abc')), 'https://api.qt.test/qt/v2/games?cursor=abc')
  assert.equal(resolveQtechNextUrl('https://api.qt.test/qt', links('v2/games?cursor=abc')), 'https://api.qt.test/qt/v2/games?cursor=abc')
  assert.equal(resolveQtechNextUrl('https://api.qt.test', [{ rel: 'NEXT', href: '/v2/games?cursor=z' }]), 'https://api.qt.test/v2/games?cursor=z')
  assert.equal(resolveQtechNextUrl('https://api.qt.test', [{ rel: 'self', href: '/v2/games' }]), null)
  assert.equal(resolveQtechNextUrl('https://api.qt.test', [{ rel: 'next', href: '' }]), null)
  assert.equal(resolveQtechNextUrl('https://api.qt.test', undefined), null)
})

test('mapQtechGame: a full QTech item becomes one casino_games row', () => {
  const row = mapQtechGame({
    id: 'EVO-crazytime',
    name: 'Crazy Time',
    provider: { id: 'EVO', name: 'Evolution Gaming' },
    category: 'LIVECASINO/GAME_SHOW/WHEEL',
    images: [{ type: 'banner', url: 'https://img/b.png' }, { type: 'logo-square', url: 'https://img/s.png' }],
    rtp: 96.08,
    volatility: { id: 'H', name: 'High' },
    features: ['MULTIPLIER'],
  })
  assert.ok(!('error' in row))
  assert.deepEqual(row, {
    externalId: 'EVO-crazytime',
    name: 'Crazy Time',
    slug: 'crazy-time',
    vendorName: 'Evolution Gaming',
    vendorSlug: 'qt-evolution-gaming',
    mainCategory: 'live_casino',
    qtType: 'GAME_SHOW',
    qtTypeKnown: true,
    thumbnailUrl: 'https://img/s.png',
    rtp: '96.08',
    volatility: 'H',
    features: ['MULTIPLIER'],
  })
})

test('mapQtechGame: missing fields become null, never junk; unusable items are rejected with a reason', () => {
  const bare = mapQtechGame({ id: 'PNG-x', name: 'X', provider: { name: 'Play N Go' } })
  assert.ok(!('error' in bare))
  if (!('error' in bare)) {
    assert.equal(bare.thumbnailUrl, null)
    assert.equal(bare.rtp, null)
    assert.equal(bare.volatility, null)
    assert.equal(bare.features, null)
    assert.equal(bare.mainCategory, 'casino')
  }
  const byId = mapQtechGame({ id: 'X-1', name: 'One', provider: { id: 'XYZ' } })
  assert.ok(!('error' in byId) && byId.vendorSlug === 'qt-xyz', 'a provider without a name falls back to its id')
  assert.match((mapQtechGame({ name: 'No id', provider: { name: 'P' } }) as { error: string }).error, /no id/)
  assert.match((mapQtechGame({ id: 'A', provider: { name: 'P' } }) as { error: string }).error, /no name/)
  assert.match((mapQtechGame({ id: 'A', name: 'A' }) as { error: string }).error, /no provider/)
  assert.match((mapQtechGame({ id: 'A', name: 'A', provider: { name: '???' } }) as { error: string }).error, /no letters/)
  assert.match((mapQtechGame({ id: 'A'.repeat(129), name: 'A', provider: { name: 'P' } }) as { error: string }).error, /longer than 128/)
})

test('game slug follows the GAP/GMAG seeds (kebab of the name), falling back to the id', () => {
  assert.equal(buildQtechGameSlug('Book of Dead!', 'PNG-bookofdead'), 'book-of-dead')
  assert.equal(buildQtechGameSlug('***', 'PNG-bookofdead'), 'png-bookofdead')
  assert.ok(buildQtechGameSlug('x'.repeat(400), 'id').length <= 200)
})

test('catalogue file: an array or a /v2/games page, non-objects dropped', () => {
  assert.equal(readQtechCatalogueFile([{ id: 'a' }, null, 'x', [1]]).length, 1)
  assert.equal(readQtechCatalogueFile({ items: [{ id: 'a' }, { id: 'b' }], links: [] }).length, 2)
  assert.throws(() => readQtechCatalogueFile({ games: [] }), /array of games/)
})
