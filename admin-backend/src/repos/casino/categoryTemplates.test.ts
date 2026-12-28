import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { mergedCategoryKey } from '@shared/casino/liveCategoryMerge.js'
import { pool } from '../../db/client.js'
import { HARDCODED_CASINO_CATEGORY_TEMPLATE, categoryTemplateForProviderKey, getCategorySlugsForGame } from './casinoRepo.js'
import { getQtechCategorySlugsForGame } from './qtechCategoryTemplate.js'

after(async () => { await pool.end() })

// Owner 2026-12-28: the Live Casino tab shows one category per game type. "Generate categories" must not bring back
// "Live Roulette" beside "Roulette": live roulette tables join Roulette, and the other live categories lose "Live".

const tabOf = (main: string) => (main === 'slots' ? 'slots' : 'live_casino')
const SAMPLES = ['Lightning Roulette', 'Blackjack VIP', 'Speed Baccarat', 'Crazy Time', 'Teen Patti', 'Andar Bahar', 'Dragon Tiger',
  "Casino Hold'em", 'Fan Tan', 'Aviator', 'Fruit Classic', 'Mega Moolah', 'Bonanza Megaways', 'Book of Dead']

for (const key of ['gapcasino', 'gmagcasino', 'qtechcasino', 'pgacasino']) {
  test(`${key} template: one category per game type on each admin tab, none named Live, one lounge per tab`, () => {
    const template = categoryTemplateForProviderKey(key)
    assert.ok(template, key)
    const general = template!.filter(c => c.type !== 'lounge')
    const names = general.map(c => `${tabOf(c.mainCategory)}:${c.name.toLowerCase()}`)
    assert.equal(new Set(names).size, names.length, `names repeat on a tab: ${names.join(', ')}`)
    assert.ok(template!.every(c => !/\blive\b/i.test(c.name)), 'no name says Live')
    assert.deepEqual(template!.filter(c => c.type === 'lounge').map(c => c.mainCategory), ['live_casino', 'slots'])
  })
}

test('every category the GAP/GMAG mapper can put a game in exists in their template', () => {
  for (const key of ['gapcasino', 'gmagcasino']) {
    const keys = new Set(categoryTemplateForProviderKey(key)!.filter(c => c.type !== 'lounge').map(c => `${c.mainCategory}:${c.slug}`))
    for (const main of ['live_casino', 'casino', 'slots'] as const) {
      for (const name of SAMPLES) {
        for (const slug of getCategorySlugsForGame(main, name, '', null)) assert.ok(keys.has(mergedCategoryKey(main, slug)), `${key} ${main}: ${name} -> ${slug}`)
      }
    }
  }
  assert.equal(HARDCODED_CASINO_CATEGORY_TEMPLATE, categoryTemplateForProviderKey('gapcasino'))
})

test('GAP and QTech together still give one category per game type', () => {
  const merged = new Map<string, { mainCategory: string; name: string }>()
  for (const key of ['gapcasino', 'qtechcasino']) {
    for (const c of categoryTemplateForProviderKey(key)!) if (!merged.has(`${c.mainCategory}:${c.slug}`)) merged.set(`${c.mainCategory}:${c.slug}`, c)
  }
  const general = [...merged.values()].filter(c => !/lounge/i.test(c.name))
  const names = general.map(c => `${tabOf(c.mainCategory)}:${c.name.toLowerCase()}`)
  assert.equal(new Set(names).size, names.length, names.join(', '))
  for (const main of ['live_casino', 'casino', 'slots'] as const) {
    for (const name of SAMPLES) {
      for (const slug of getQtechCategorySlugsForGame(main, name, '', null)) assert.ok(merged.has(mergedCategoryKey(main, slug)), `qtech ${main}: ${name}`)
      for (const slug of getCategorySlugsForGame(main, name, '', null)) assert.ok(merged.has(mergedCategoryKey(main, slug)), `gap ${main}: ${name}`)
    }
  }
})
