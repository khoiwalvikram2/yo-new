/**
 * Categories a whitelabel gets for QTech from "Generate categories" (provisionCasinoCategoriesFromProvidersForTenant),
 * and the rules that put each QTech game into them. Pure: no database access.
 *
 * The template starts with GW's existing GAP/GMAG categories under the SAME slugs, so a whitelabel that runs
 * GMAG and QTech together gets one "Live Roulette", not two; QTech only adds the tabs GAP/GMAG never needed
 * (QTech's casino tab also carries crash, instant-win, lottery and virtual games). The extra categories exist
 * only when QTech is enabled for the whitelabel, and GAP/GMAG games keep their own mapper
 * (casinoRepo getCategorySlugsForGame), so a GAP/GMAG whitelabel gets exactly what it got before.
 *
 * The keyword rules are ported from the QTech platform's casinoCategoryTemplate (owner list 2026-11-21) and
 * mapped onto GW's slugs. A game may land in several categories; one that matches nothing goes to the tab's
 * fallback. QTech's own game type (e.g. CRASH) is not stored, so the rules read the name, the slug and the
 * names in the raw `features` payload.
 */
import type { CasinoCategoryDbType } from '@src/domains/casino/categoryType.js'
import { CASINO_LOUNGE_DEFAULT_CATEGORIES } from '@shared/casino/defaultLounge.js'
import { mergeLiveTemplate } from '@shared/casino/liveCategoryMerge.js'

type CasinoMainCategory = 'live_casino' | 'casino' | 'slots'

export type CategoryTemplateEntry = {
  mainCategory: CasinoMainCategory
  name: string
  slug: string
  order: number
  type?: CasinoCategoryDbType
}

const g = (mainCategory: CasinoMainCategory, order: number, name: string, slug: string): CategoryTemplateEntry =>
  ({ mainCategory, name, slug, order, type: 'general' })

// Written as GW's live/casino twins, then folded (mergeLiveTemplate, owner 2026-12-28): the Live Casino tab shows one
// category per game type, so "Live Roulette" joins "Roulette" and the other live categories lose "Live". The mapper
// below still answers in its own tab's slugs; provisioning reads them through mergedCategoryKey.
export const QTECH_DEFAULT_CASINO_CATEGORIES: CategoryTemplateEntry[] = mergeLiveTemplate([
  // Live casino: GW's five, then QTech's extra live tables.
  g('live_casino', 1, 'Live Roulette', 'live-roulette'),
  g('live_casino', 2, 'Live Blackjack', 'live-blackjack'),
  g('live_casino', 3, 'Live Baccarat', 'live-baccarat'),
  g('live_casino', 4, 'Live Game Shows', 'live-game-shows'),
  g('live_casino', 5, 'Live Teen Patti', 'live-teen-patti'),
  g('live_casino', 6, 'Live Andar Bahar', 'live-andar-bahar'),
  g('live_casino', 7, 'Live Dragon Tiger', 'live-dragon-tiger'),
  g('live_casino', 8, 'Live Sic Bo', 'live-sic-bo'),
  g('live_casino', 9, 'Live Poker', 'live-poker'),
  g('live_casino', 10, 'More Live Games', 'live-others'),
  // Casino: GW's six, then the QTech game types GAP/GMAG do not have.
  g('casino', 1, 'Indian Games', 'indian-games'),
  g('casino', 2, 'Blackjack', 'blackjack'),
  g('casino', 3, 'Roulette', 'roulette'),
  g('casino', 4, 'Baccarat', 'baccarat'),
  g('casino', 5, 'Poker', 'poker'),
  g('casino', 6, 'Table Games', 'table-games'),
  g('casino', 7, 'Crash Games', 'crash-games'),
  g('casino', 8, 'Instant Win', 'instant-win'),
  g('casino', 9, 'Lottery & Bingo', 'lottery'),
  g('casino', 10, 'Virtual Games', 'virtual-games'),
  g('casino', 11, 'More Games', 'others'),
  // Slots: GW's four, unchanged.
  g('slots', 1, 'Classic Slots', 'classic-slots'),
  g('slots', 2, 'Video Slots', 'video-slots'),
  g('slots', 3, 'Jackpot Slots', 'jackpot-slots'),
  g('slots', 4, 'Megaways Slots', 'megaways-slots'),
  ...CASINO_LOUNGE_DEFAULT_CATEGORIES,
])

const ANDAR_BAHAR = ['andar bahar', 'andhar bahar', 'andher bahar', 'andarbahar']
const TEEN_PATTI = ['teen patti', 'teenpatti', '3 patti']
const DRAGON_TIGER = ['dragon tiger', 'dragontiger']
const SIC_BO = ['sic bo', 'sicbo']
const POKER = ['poker', "hold'em", 'holdem', 'caribbean', 'three card', '3 card', 'pok deng', 'deuces wild', 'jacks or better', 'tens or better']

type Rule = { keywords: string[]; slug: string }

const LIVE_RULES: Rule[] = [
  { keywords: ['roulette', 'roleta', 'ruleta'], slug: 'live-roulette' },
  { keywords: ['blackjack', 'black jack'], slug: 'live-blackjack' },
  { keywords: ['baccarat', 'speed bac', 'bac bo'], slug: 'live-baccarat' },
  { keywords: ['game show', 'gameshow', 'dream catcher', 'crazy time', 'monopoly', 'deal or no deal', 'mega ball', 'lightning dice', 'football studio', 'wheel'], slug: 'live-game-shows' },
  // GW files live Andar Bahar under Live Teen Patti (its Indian live tables); kept so, plus its own tab.
  { keywords: [...TEEN_PATTI, ...ANDAR_BAHAR], slug: 'live-teen-patti' },
  { keywords: ANDAR_BAHAR, slug: 'live-andar-bahar' },
  { keywords: DRAGON_TIGER, slug: 'live-dragon-tiger' },
  { keywords: SIC_BO, slug: 'live-sic-bo' },
  { keywords: POKER, slug: 'live-poker' },
]

const CASINO_RULES: Rule[] = [
  { keywords: [...TEEN_PATTI, ...ANDAR_BAHAR, ...DRAGON_TIGER, 'rummy', 'rummi', 'lucky 7', 'lucky7', '32 cards', 'matka', 'jhandi munda', 'indian', 'bollywood'], slug: 'indian-games' },
  { keywords: ['blackjack', 'black jack'], slug: 'blackjack' },
  { keywords: ['roulette', 'roleta', 'ruleta'], slug: 'roulette' },
  { keywords: ['baccarat', 'speed bac', 'bac bo'], slug: 'baccarat' },
  { keywords: POKER, slug: 'poker' },
  { keywords: [...SIC_BO, ...DRAGON_TIGER, 'craps', 'casino war', 'red dog', 'higher lower', 'higher or lower', 'hi lo', 'hilo', 'table game', 'tablegame'], slug: 'table-games' },
  { keywords: ['crash', 'aviator', 'jetx', 'jet x', 'spaceman', 'aviatrix', 'limbo', 'rocket'], slug: 'crash-games' },
  { keywords: ['instant win', 'instantwin', 'scratch', 'plinko', 'mines', 'coin flip'], slug: 'instant-win' },
  { keywords: ['lottery', 'lotto', 'keno', 'bingo', 'lucky number'], slug: 'lottery' },
  { keywords: ['virtual', 'esport', 'e sport', 'v sport'], slug: 'virtual-games' },
]

const SLOTS_RULES: Rule[] = [
  { keywords: ['classic', 'fruit', '3 reel', '3reel'], slug: 'classic-slots' },
  { keywords: ['jackpot', 'megajackpot', 'progressive'], slug: 'jackpot-slots' },
  { keywords: ['megaways', 'megaway'], slug: 'megaways-slots' },
]

const RULES: Record<CasinoMainCategory, Rule[]> = { live_casino: LIVE_RULES, casino: CASINO_RULES, slots: SLOTS_RULES }

const FALLBACK: Record<CasinoMainCategory, string> = { live_casino: 'live-others', casino: 'others', slots: 'video-slots' }

/** Lower-cased words, `-` and `_` read as spaces, so "BONUS_BUY" and "andar-bahar" match their spaced keyword. */
const words = (value: unknown) => String(value ?? '').toLowerCase().replace(/[_-]+/g, ' ')

/** Names in the raw QTech `features` payload: strings, `{ id, name }` objects, or `{ gameType, category }`. */
function featureText(features: unknown): string {
  if (features == null) return ''
  if (typeof features === 'string') return words(features)
  if (Array.isArray(features)) {
    return features
      .map((f) => (f && typeof f === 'object' ? `${words((f as { name?: unknown }).name)} ${words((f as { id?: unknown }).id)}` : words(f)))
      .join(' ')
  }
  if (typeof features === 'object') {
    const f = features as { gameType?: unknown; category?: unknown }
    return `${words(f.gameType)} ${words(f.category)}`
  }
  return ''
}

/** Category slugs (from QTECH_DEFAULT_CASINO_CATEGORIES) for one QTech game, within its own tab. */
export function getQtechCategorySlugsForGame(
  mainCategory: CasinoMainCategory,
  name: string,
  slug: string,
  features: unknown,
): string[] {
  const text = ` ${words(name)} ${words(slug)} ${featureText(features)} `
  const slugs = new Set<string>()
  for (const { keywords, slug: target } of RULES[mainCategory] ?? []) {
    if (keywords.some((k) => text.includes(k))) slugs.add(target)
  }
  if (slugs.size === 0) slugs.add(FALLBACK[mainCategory])
  return [...slugs]
}
