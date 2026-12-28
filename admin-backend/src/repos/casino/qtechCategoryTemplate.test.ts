import test from 'node:test'
import assert from 'node:assert/strict'
import { mergedCategoryKey } from '@shared/casino/liveCategoryMerge.js'
import { QTECH_DEFAULT_CASINO_CATEGORIES, getQtechCategorySlugsForGame } from './qtechCategoryTemplate.js'

// Owner 2026-12-28: one category per game type on the Live Casino tab, so live twins ("Live Roulette") fold into the
// casino category ("Roulette") and the other live categories drop "Live" from their names.
test('template: one category per game type; GW slugs kept, extras after them, one lounge per admin tab', () => {
  const byKey = new Map(QTECH_DEFAULT_CASINO_CATEGORIES.map(c => [`${c.mainCategory}:${c.slug}`, c]))
  // The categories GAP/GMAG also create, with the same name and order.
  const gw: Array<[string, string, string, number]> = [
    ['live_casino', 'live-game-shows', 'Game Shows', 4], ['live_casino', 'live-teen-patti', 'Teen Patti', 5],
    ['casino', 'indian-games', 'Indian Games', 1], ['casino', 'blackjack', 'Blackjack', 2], ['casino', 'roulette', 'Roulette', 3],
    ['casino', 'baccarat', 'Baccarat', 4], ['casino', 'poker', 'Poker', 5], ['casino', 'table-games', 'Table Games', 6],
    ['slots', 'classic-slots', 'Classic Slots', 1], ['slots', 'video-slots', 'Video Slots', 2],
    ['slots', 'jackpot-slots', 'Jackpot Slots', 3], ['slots', 'megaways-slots', 'Megaways Slots', 4],
  ]
  for (const [main, slug, name, order] of gw) {
    const c = byKey.get(`${main}:${slug}`)
    assert.ok(c, `${main}:${slug}`)
    assert.equal(c!.name, name)
    assert.equal(c!.order, order)
  }
  for (const gone of ['live-roulette', 'live-blackjack', 'live-baccarat', 'live-poker', 'live-others']) assert.ok(!byKey.has(`live_casino:${gone}`), `${gone} folded into its casino category`)
  assert.ok(QTECH_DEFAULT_CASINO_CATEGORIES.every(c => !/\blive\b/i.test(c.name)), 'no name says Live')
  assert.equal(byKey.size, QTECH_DEFAULT_CASINO_CATEGORIES.length, 'no (tab, slug) twice')
  for (const main of ['live_casino', 'casino', 'slots']) {
    const orders = QTECH_DEFAULT_CASINO_CATEGORIES.filter(c => c.mainCategory === main && c.type !== 'lounge').map(c => c.order)
    assert.equal(new Set(orders).size, orders.length, `${main}: orders are unique`)
  }
  assert.deepEqual(QTECH_DEFAULT_CASINO_CATEGORIES.filter(c => c.type === 'lounge').map(c => c.mainCategory), ['live_casino', 'slots'], 'one lounge per admin tab')
})

test('every category the mapper can put a game in exists in the template', () => {
  const samples = ['Roulette', 'Blackjack', 'Baccarat', 'Crazy Time', 'Teen Patti', 'Andar Bahar', 'Dragon Tiger', 'Sic Bo',
    "Casino Hold'em", 'Aviator', 'Scratch Gold', 'Keno', 'Virtual Football', 'Craps', 'Fishing Kingdom',
    'Fruit Classic', 'Mega Moolah', 'Bonanza Megaways', 'Book of Dead', 'Fan Tan']
  const keys = new Set(QTECH_DEFAULT_CASINO_CATEGORIES.filter(c => c.type !== 'lounge').map(c => `${c.mainCategory}:${c.slug}`))
  for (const main of ['live_casino', 'casino', 'slots'] as const) {
    for (const name of samples) {
      for (const s of getQtechCategorySlugsForGame(main, name, '', null)) assert.ok(keys.has(mergedCategoryKey(main, s)), `${main}: ${name} -> ${s}`)
    }
  }
  assert.equal(mergedCategoryKey('live_casino', getQtechCategorySlugsForGame('live_casino', 'Lightning Roulette', '', null)[0]!), 'casino:roulette')
})

test('live casino games', () => {
  const live = (name: string) => getQtechCategorySlugsForGame('live_casino', name, '', null).sort()
  assert.deepEqual(live('Lightning Roulette'), ['live-roulette'])
  assert.deepEqual(live('Speed Baccarat A'), ['live-baccarat'])
  assert.deepEqual(live('Crazy Time'), ['live-game-shows'])
  assert.deepEqual(live('Super Andar Bahar'), ['live-andar-bahar', 'live-teen-patti'])
  assert.deepEqual(live('Teen Patti Face Off'), ['live-teen-patti'])
  assert.deepEqual(live('Dragon Tiger'), ['live-dragon-tiger'])
  assert.deepEqual(live("Casino Hold'em"), ['live-poker'])
  assert.deepEqual(live('Fan Tan'), ['live-others'], 'nothing matched: the live fallback')
})

test('casino tab games: QTech types GAP/GMAG never had get their own tabs', () => {
  const casino = (name: string, slug = '') => getQtechCategorySlugsForGame('casino', name, slug, null).sort()
  assert.deepEqual(casino('Aviator'), ['crash-games'])
  assert.deepEqual(casino('Spaceman'), ['crash-games'])
  assert.deepEqual(casino('Scratch Dice'), ['instant-win'])
  assert.deepEqual(casino('Keno Pop'), ['lottery'])
  assert.deepEqual(casino('Virtual Horse Racing'), ['virtual-games'])
  assert.deepEqual(casino('Teen Patti'), ['indian-games'])
  assert.deepEqual(casino('Dragon Tiger'), ['indian-games', 'table-games'])
  assert.deepEqual(casino('Jacks or Better'), ['poker'])
  assert.deepEqual(casino('European Roulette'), ['roulette'])
  assert.deepEqual(casino('Fishing Kingdom'), ['others'], 'nothing matched: More Games, not Table Games')
  assert.deepEqual(casino('Mystery', 'andar-bahar-classic'), ['indian-games'], 'the slug is read with dashes as spaces')
})

test('slots: same four tabs and fallback as GAP/GMAG; feature names count', () => {
  const slots = (name: string, features: unknown = null) => getQtechCategorySlugsForGame('slots', name, '', features).sort()
  assert.deepEqual(slots('Book of Dead'), ['video-slots'])
  assert.deepEqual(slots('Fruit Shop'), ['classic-slots'])
  assert.deepEqual(slots('Bonanza Megaways'), ['megaways-slots'])
  assert.deepEqual(slots('Mega Moolah Jackpot'), ['jackpot-slots'])
  assert.deepEqual(slots('Gonzo', ['MEGAWAYS']), ['megaways-slots'])
  assert.deepEqual(slots('Gonzo', [{ id: 'PROGRESSIVE_JACKPOT', name: 'Progressive jackpot' }]), ['jackpot-slots'])
  assert.deepEqual(slots('Gonzo', { gameType: 'classic' }), ['classic-slots'])
  assert.deepEqual(slots('Gonzo', 'not-a-feature-list'), ['video-slots'])
})
