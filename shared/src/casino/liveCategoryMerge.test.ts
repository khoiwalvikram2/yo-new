import test from 'node:test'
import assert from 'node:assert/strict'
import {
  LIVE_CATEGORY_PLAIN_NAMES,
  formatLiveCategoryMergeReport,
  LIVE_CATEGORY_TWINS,
  mergeLiveTemplate,
  mergedCategoryKey,
  planLiveCategoryMerge,
  type MergeCategoryRow,
} from './liveCategoryMerge.js'

// Owner 2026-12-28: "Live roulette and Roulette name se do category hai but hme sirf ek Roulette name se category hone
// chaiye"; the four live categories with no casino twin drop "Live" from their name; the empty second lounge goes.

let nextId = 1
const row = (mainCategory: MergeCategoryRow['mainCategory'], slug: string, name: string, gameIds: number[] = [], extra: Partial<MergeCategoryRow> = {}): MergeCategoryRow =>
  ({ id: nextId++, mainCategory, type: 'general', slug, name, order: 1, gameIds, ...extra })

test('a live table is filed under its casino twin; every other key stays in its own tab', () => {
  assert.equal(mergedCategoryKey('live_casino', 'live-roulette'), 'casino:roulette')
  assert.equal(mergedCategoryKey('live_casino', 'live-blackjack'), 'casino:blackjack')
  assert.equal(mergedCategoryKey('live_casino', 'live-baccarat'), 'casino:baccarat')
  assert.equal(mergedCategoryKey('live_casino', 'live-poker'), 'casino:poker')
  assert.equal(mergedCategoryKey('live_casino', 'live-others'), 'casino:others')
  assert.equal(mergedCategoryKey('live_casino', 'live-teen-patti'), 'live_casino:live-teen-patti')
  assert.equal(mergedCategoryKey('casino', 'roulette'), 'casino:roulette')
  assert.equal(mergedCategoryKey('slots', 'live-roulette'), 'slots:live-roulette', 'only the live tab folds')
})

test('a template keeps one category per game type: twins fold and the rest lose "Live"', () => {
  const template = [
    { mainCategory: 'live_casino' as const, name: 'Live Roulette', slug: 'live-roulette', order: 1, type: 'general' as const },
    { mainCategory: 'live_casino' as const, name: 'Live Poker', slug: 'live-poker', order: 9, type: 'general' as const },
    { mainCategory: 'live_casino' as const, name: 'Live Teen Patti', slug: 'live-teen-patti', order: 5, type: 'general' as const },
    { mainCategory: 'live_casino' as const, name: 'Live Game Shows', slug: 'live-game-shows', order: 4, type: 'general' as const },
    { mainCategory: 'casino' as const, name: 'Roulette', slug: 'roulette', order: 3, type: 'general' as const },
    { mainCategory: 'slots' as const, name: 'Video Slots', slug: 'video-slots', order: 2, type: 'general' as const },
  ]
  const merged = mergeLiveTemplate(template)
  const keys = merged.map(c => `${c.mainCategory}:${c.slug}:${c.name}`)
  assert.deepEqual(keys, [
    'casino:poker:Poker', // no casino twin in this template: the live entry becomes it, so its games still land
    'live_casino:live-teen-patti:Teen Patti',
    'live_casino:live-game-shows:Game Shows',
    'casino:roulette:Roulette',
    'slots:video-slots:Video Slots',
  ])
  for (const c of merged) assert.ok(merged.some(t => `${t.mainCategory}:${t.slug}` === mergedCategoryKey(c.mainCategory, c.slug)))
  assert.deepEqual(template[0], { mainCategory: 'live_casino', name: 'Live Roulette', slug: 'live-roulette', order: 1, type: 'general' }, 'the input is not changed')
})

test('the lists name every live twin once and no plain name keeps "Live"', () => {
  const lives = LIVE_CATEGORY_TWINS.map(t => t.live)
  assert.equal(new Set(lives).size, lives.length)
  for (const slug of lives) assert.equal(LIVE_CATEGORY_PLAIN_NAMES[slug], undefined, `${slug} folds, it is not renamed`)
  for (const name of [...Object.values(LIVE_CATEGORY_PLAIN_NAMES), ...LIVE_CATEGORY_TWINS.map(t => t.name)]) assert.doesNotMatch(name, /live/i)
})

test('the asiaclub list: four twins fold into their casino category, four live ones are renamed, the empty lounge goes', () => {
  const roulette = row('casino', 'roulette', 'Roulette', [1, 2, 3])
  const liveRoulette = row('live_casino', 'live-roulette', 'Live Roulette', [3, 9])
  const blackjack = row('live_casino', 'blackjack', 'Blackjack', [4]) // moved onto live_casino by a reorder: still the twin
  const liveBlackjack = row('live_casino', 'live-blackjack', 'Live Blackjack', [5, 6, 7])
  const baccarat = row('casino', 'baccarat', 'Baccarat', [8])
  const liveBaccarat = row('live_casino', 'live-baccarat', 'Live Baccarat', [])
  const poker = row('casino', 'poker', 'Poker', [10])
  const livePoker = row('live_casino', 'live-poker', 'Live Poker', [11, 12])
  const teenPatti = row('live_casino', 'live-teen-patti', 'Live Teen Patti', [13])
  const andarBahar = row('live_casino', 'live-andar-bahar', 'Live Andar Bahar', [14])
  const dragonTiger = row('live_casino', 'live-dragon-tiger', 'Live Dragon Tiger', [])
  const gameShows = row('live_casino', 'live-game-shows', 'Live Game Shows', [])
  const lounge = row('live_casino', 'casino-lounge', 'Casino lounge', [20, 21], { type: 'lounge', order: 1 })
  const emptyLounge = row('casino', 'casino-lounge', 'Casino lounge', [], { type: 'lounge', order: 90 })
  const slotsLounge = row('slots', 'casino-lounge', 'Casino lounge', [], { type: 'lounge', order: 90 })
  const indian = row('casino', 'indian-games', 'Indian Games', [13, 14])
  const plan = planLiveCategoryMerge([roulette, liveRoulette, blackjack, liveBlackjack, baccarat, liveBaccarat, poker, livePoker,
    teenPatti, andarBahar, dragonTiger, gameShows, lounge, emptyLounge, slotsLounge, indian])

  assert.deepEqual(plan.merges.map(m => [m.from.slug, m.into.slug, m.moveGameIds, m.alreadyIn]), [
    ['live-roulette', 'roulette', [9], 1],
    ['live-blackjack', 'blackjack', [5, 6, 7], 0],
    ['live-baccarat', 'baccarat', [], 0],
    ['live-poker', 'poker', [11, 12], 0],
  ])
  assert.deepEqual(plan.renames.map(r => [r.category.slug, r.name]), [
    ['live-teen-patti', 'Teen Patti'], ['live-andar-bahar', 'Andar Bahar'], ['live-dragon-tiger', 'Dragon Tiger'], ['live-game-shows', 'Game Shows'],
  ])
  assert.deepEqual(plan.removeEmptyLounges.map(c => c.id), [emptyLounge.id], 'the slots lounge is another tab; the lounge with games stays')
  assert.deepEqual(plan.skipped, [])
})

test('a live twin with no casino category is renamed to it; a taken name or a second lounge with games is only reported', () => {
  const livePoker = row('live_casino', 'live-poker', 'Live Poker', [1])
  const teenPatti = row('live_casino', 'live-teen-patti', 'Live Teen Patti', [2])
  const handMade = row('casino', 'teen-patti-special', 'teen patti', [3])
  const loungeA = row('live_casino', 'casino-lounge', 'Casino lounge', [4], { type: 'lounge' })
  const loungeB = row('casino', 'casino-lounge', 'Casino lounge', [5], { type: 'lounge' })
  const plan = planLiveCategoryMerge([livePoker, teenPatti, handMade, loungeA, loungeB])
  assert.deepEqual(plan.merges, [])
  assert.deepEqual(plan.renames.map(r => [r.category.slug, r.name]), [['live-poker', 'Poker']])
  assert.deepEqual(plan.removeEmptyLounges, [])
  assert.equal(plan.skipped.length, 2)
  assert.match(plan.skipped[0], /Live Teen Patti.*Teen Patti/)
  assert.match(plan.skipped[1], /lounge/i)
})

test('an already merged list plans nothing', () => {
  const plan = planLiveCategoryMerge([
    row('casino', 'roulette', 'Roulette', [1, 2]),
    row('live_casino', 'live-teen-patti', 'Teen Patti', [3]),
    row('live_casino', 'casino-lounge', 'Casino lounge', [4], { type: 'lounge' }),
    row('slots', 'casino-lounge', 'Casino lounge', [], { type: 'lounge' }),
  ])
  assert.deepEqual(plan, { merges: [], renames: [], removeEmptyLounges: [], skipped: [] })
})

test('the report says each change in plain words, with no arrow characters (the owner pastes it into a shell)', () => {
  const rows = [
    row('live_casino', 'live-roulette', 'Live Roulette', [1, 2]),
    row('casino', 'roulette', 'Roulette', [2]),
    row('live_casino', 'live-teen-patti', 'Live Teen Patti', [3]),
    row('live_casino', 'casino-lounge', 'Casino lounge', [4], { type: 'lounge' }),
    row('casino', 'casino-lounge', 'Casino lounge', [], { type: 'lounge' }),
    row('slots', 'video-slots', 'Video Slots', [9]),
  ]
  const plan = planLiveCategoryMerge(rows)
  const lines = formatLiveCategoryMergeReport({ before: rows, plan, applied: { gamesMoved: 1, categoriesDeleted: 1, renamed: 1, loungesRemoved: 1 }, after: rows })
  const text = lines.join('\n')
  assert.match(text, /merge +Live Roulette \(2 games\) into Roulette \(1 games\): 1 added, 1 already there/)
  assert.match(text, /rename +Live Teen Patti to Teen Patti/)
  assert.match(text, /remove +empty Casino lounge on casino #\d+/)
  assert.match(text, /Result: 1 games moved, 1 categories merged away, 1 renamed, 1 empty lounges removed/)
  assert.ok(!text.includes('Video Slots'), 'only the Live Casino tab is listed')
  assert.ok(!/[<>]/.test(text), 'no < or > anywhere')
  const nothing = formatLiveCategoryMergeReport({ before: [], plan: planLiveCategoryMerge([]), applied: { gamesMoved: 0, categoriesDeleted: 0, renamed: 0, loungesRemoved: 0 }, after: [] })
  assert.ok(nothing.some((l) => /nothing to change/.test(l)))
})

test('a live twin is not folded into a casino category that is switched off: players would lose its tables', () => {
  const liveRoulette = row('live_casino', 'live-roulette', 'Live Roulette', [1])
  const roulette = row('casino', 'roulette', 'Roulette', [2], { isActive: false })
  const liveBlackjack = row('live_casino', 'live-blackjack', 'Live Blackjack', [3], { isActive: false })
  const blackjack = row('casino', 'blackjack', 'Blackjack', [4], { isActive: false })
  const plan = planLiveCategoryMerge([liveRoulette, roulette, liveBlackjack, blackjack])
  assert.deepEqual(plan.merges.map((m) => m.from.slug), ['live-blackjack'], 'both off: folding hides nothing')
  assert.deepEqual(plan.renames, [])
  assert.equal(plan.skipped.length, 1)
  assert.match(plan.skipped[0]!, /Live Roulette.*Roulette.*switched off/)
  const lines = formatLiveCategoryMergeReport({ before: [roulette], plan, applied: { gamesMoved: 0, categoriesDeleted: 0, renamed: 0, loungesRemoved: 0 }, after: [roulette] })
  assert.ok(lines.some((l) => /Roulette .*\boff\b/.test(l)), 'the listing marks a switched-off category')
})
