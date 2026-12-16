/** The shell's left column on /casino and /slots (MainLayout): CasinoSearch renders the category rail into it. */
export const LOBBY_RAIL_SLOT_ID = 'nova-lobby-rail'

/** The "All" tab: it scrolls back to the top of the lobby rather than to a row. */
export const ALL_TAB = 'all'

/** One lobby category as the tabs and the rows both know it; `count` is null while unknown. */
export type LobbyCategory = { id: string; name: string; count: number | null; iconData: string | null }

/** Admin category icons arrive as data URLs, http URLs or bare base64 PNG. */
export function categoryIconSrc(iconData: string): string {
  return iconData.startsWith('data:') || iconData.startsWith('http') ? iconData : `data:image/png;base64,${iconData}`
}

/**
 * The card shape of a lobby row, from its category name (Featured Lounge, owner 2026-12-05):
 * - `wide`: crash, instant, game-show and jackpot rows, as landscape cards with the art on the left;
 * - `poster`: Indian card games, as tall framed cards;
 * - `classic`: every other row, as the 3:2 tile.
 * Provider art is mostly 300×200, so no shape crops it: the extra frame is the art's own blurred backdrop.
 */
export type RowShape = 'classic' | 'poster' | 'wide'

const WIDE_ROW = /crash|instant|aviator|mines|arcade|fish|game\s*show|wheel|lotter|keno|bingo|scratch|jackpot|megaways/i
const POSTER_ROW = /indian|teen\s*patti|andar|bahar|dragon\s*tiger|lucky\s*7|32\s*card|poker|rummy|ludo|matka|bollywood/i

export function rowShape(name: string): RowShape {
  if (WIDE_ROW.test(name)) return 'wide'
  if (POSTER_ROW.test(name)) return 'poster'
  return 'classic'
}

/** The keyword glyph a category shows when the admin gave it no icon (CategoryGlyph draws it). */
export type GlyphKey = 'roulette' | 'show' | 'crash' | 'jackpot' | 'slots' | 'cards' | 'featured' | 'top' | 'table' | 'lounge' | 'live' | 'game'

const GLYPHS: Array<[RegExp, GlyphKey]> = [
  [/roulette/i, 'roulette'],
  [/game\s*show|wheel/i, 'show'],
  [/crash|aviator|instant|mines/i, 'crash'],
  [/jackpot/i, 'jackpot'],
  [/megaways|slot|reel/i, 'slots'],
  [/teen\s*patti|andar|bahar|indian|poker|blackjack|baccarat|card|rummy|dragon/i, 'cards'],
  [/featured/i, 'featured'],
  [/top|popular|hot/i, 'top'],
  [/table|dice|sic\s*bo|craps/i, 'table'],
  [/lounge/i, 'lounge'],
  [/live/i, 'live'],
]

export function glyphKey(name: string): GlyphKey {
  return GLYPHS.find(([pattern]) => pattern.test(name))?.[1] ?? 'game'
}
