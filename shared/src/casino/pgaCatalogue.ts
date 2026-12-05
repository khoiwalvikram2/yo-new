/**
 * PGA game catalogue: the pure half of `scripts/seedPgaCasino.ts` (no database, no network).
 *
 * A PGA `/games` row (guide §3.2) looks like
 *   { gameCode: 'bt_5PK', name: '5PK', nameZh: null, providerId: 'btgaming', gameType: 'arcade',
 *     devices: ['desktop','mobile'], currencies: ['INR'], countryBlocks: [], thumbnailUrl, rtp: null,
 *     freegame, freespin, buyFeature, hasJackpot, releaseAt: null }
 * and becomes one `casino_games` row under the PGA API provider (key 'pgacasino'), external_id
 * 'pga_bt_5PK' (see PGA_EXTERNAL_ID_PREFIX).
 */
import { PGA_PROVIDER_KEY, PGA_PROVIDER_NAME } from './pgaApi.js'

export { PGA_PROVIDER_KEY, PGA_PROVIDER_NAME }

export type CasinoMainCategory = 'live_casino' | 'casino' | 'slots'

/**
 * PGA's game providers ("vendors" in GW) get their own `casino_vendors` rows, slug `pga-<providerId>`.
 * casino_vendors is global by slug, and GMAG / GAP / QTech each keep their own rows for the same
 * studios (see QTECH_VENDOR_SLUG_PREFIX): sharing a row would make PGA's default-off hide the other
 * aggregator's vendor, and one tenant toggle would switch both. PGA's providerId is a stable code
 * ("ppa", "jili"), so the slug never moves when PGA renames a provider.
 */
export const PGA_VENDOR_SLUG_PREFIX = 'pga-'

/**
 * PGA games are stored as casino_games.external_id = 'pga_<gameCode>'. external_id is unique only
 * per API provider, and PGA's codes ('jili_7up7down') already collide with GMAG's; the player's
 * casinoUrl and GAP's callbacks look a game up by external_id alone, so an unprefixed code could
 * launch, or book a bet against, the other aggregator's game. Callbacks and /launch speak PGA's
 * own gameCode: convert at that boundary with these two.
 */
export const PGA_EXTERNAL_ID_PREFIX = 'pga_'

export function pgaExternalId(gameCode: string): string {
  return `${PGA_EXTERNAL_ID_PREFIX}${gameCode}`
}

/** The PGA gameCode of a stored external_id; null when it is not a PGA id. */
export function pgaGameCodeFromExternalId(externalId: string): string | null {
  return externalId.startsWith(PGA_EXTERNAL_ID_PREFIX) && externalId.length > PGA_EXTERNAL_ID_PREFIX.length
    ? externalId.slice(PGA_EXTERNAL_ID_PREFIX.length)
    : null
}

const VENDOR_NAME_MAX = 120
const VENDOR_SLUG_MAX = 160
const GAME_NAME_MAX = 200
const GAME_SLUG_MAX = 200
const EXTERNAL_ID_MAX = 128
const URL_MAX = 1000

/** §3.2: a closed set of 12 values. Live dealer is live casino, slots are slots, the rest is casino. */
const GAME_TYPE_MAP: Record<string, CasinoMainCategory> = {
  slots: 'slots',
  live: 'live_casino',
  sports: 'casino',
  fish: 'casino',
  table: 'casino',
  virtual: 'casino',
  crash: 'casino',
  instant: 'casino',
  arcade: 'casino',
  bingo: 'casino',
  lotto: 'casino',
  unknown: 'casino',
}

export function str(v: unknown): string | null {
  if (v === null || v === undefined || typeof v === 'object') return null
  const s = String(v).trim()
  return s === '' ? null : s
}

export function kebabCase(input: string): string {
  return String(input || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export function pgaMainCategory(gameType: unknown): { main: CasinoMainCategory; known: boolean } {
  const type = str(gameType)?.toLowerCase()
  const hit = type ? GAME_TYPE_MAP[type] : undefined
  return hit ? { main: hit, known: true } : { main: 'casino', known: false }
}

export function pgaVendorSlug(providerId: string): string | null {
  const k = kebabCase(providerId)
  if (!k) return null
  return `${PGA_VENDOR_SLUG_PREFIX}${k}`.slice(0, VENDOR_SLUG_MAX).replace(/-+$/, '')
}

/** `rtp` is "96.50" or a range "97%-98%"; numeric(5,2) keeps a single value only (0 < rtp <= 100). */
export function pickPgaRtp(raw: unknown): string | null {
  const s = str(raw)
  if (!s || s.includes('-')) return null
  const n = Number(s.replace('%', ''))
  if (!Number.isFinite(n) || n <= 0 || n > 100) return null
  return n.toFixed(2)
}

function stringList(v: unknown): string[] {
  return Array.isArray(v) ? v.map((x) => str(x)).filter((x): x is string => x != null) : []
}

export interface PgaProviderInfo {
  providerId: string
  name: string
}

/** CJK, Arabic, Cyrillic, kana and hangul: the scripts the seed also keeps out of game names. */
const NON_LATIN = /[\u0400-\u04FF\u4E00-\u9FFF\u3040-\u309F\u30A0-\u30FF\uAC00-\uD7AF\u0600-\u06FF]/g

/**
 * `/providers` rows -> providerId -> display name. A name partly in another script ("V8 棋牌") keeps
 * its Latin part ("V8"); one with no Latin part falls back to the provider id.
 */
export function readPgaProviders(rows: Record<string, unknown>[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const r of rows) {
    const id = str(r.providerId)
    if (!id) continue
    const latin = (str(r.name) ?? '').replace(NON_LATIN, ' ').replace(/\s+/g, ' ').trim()
    out.set(id, (latin || id).slice(0, VENDOR_NAME_MAX))
  }
  return out
}

export interface PgaGameRow {
  externalId: string
  name: string
  slug: string
  vendorName: string
  vendorSlug: string
  mainCategory: CasinoMainCategory
  gameType: string | null
  gameTypeKnown: boolean
  thumbnailUrl: string | null
  rtp: string | null
  features: Record<string, unknown>
}

export type PgaSkipReason = 'currency' | 'country' | 'unreleased' | 'sports'

/**
 * Map one `/games` row. A game the site cannot actually open for GW's players is skipped, not
 * imported: one not offered in the site currency, one whose provider contract blocks the launch
 * country (§3.1: the launch refuses it), one with a future release time (GAME_NOT_RELEASED), and a
 * sports game: sports providers launch through a client SDK (§3.1 launchType "sdk") that GW's player
 * sites do not have, so the launch would always fail.
 */
export function mapPgaGame(
  g: Record<string, unknown>,
  providerNames: Map<string, string>,
  opts: { currency: string; country: string; now?: Date }
): PgaGameRow | { skip: PgaSkipReason; externalId: string } | { error: string } {
  const gameCode = str(g.gameCode)
  if (!gameCode) return { error: 'no gameCode' }
  const externalId = pgaExternalId(gameCode)
  if (externalId.length > EXTERNAL_ID_MAX) return { error: `gameCode longer than ${EXTERNAL_ID_MAX - PGA_EXTERNAL_ID_PREFIX.length} (${gameCode.slice(0, 40)}...)` }
  const fullName = str(g.name)
  if (!fullName) return { error: `no name (gameCode ${gameCode})` }
  const providerId = str(g.providerId)
  if (!providerId) return { error: `no providerId (gameCode ${gameCode})` }
  const vendorSlug = pgaVendorSlug(providerId)
  if (!vendorSlug) return { error: `providerId has no letters or digits (gameCode ${gameCode})` }

  if (str(g.gameType)?.toLowerCase() === 'sports') return { skip: 'sports', externalId }
  const currencies = stringList(g.currencies).map((c) => c.toUpperCase())
  if (!currencies.includes(opts.currency.toUpperCase())) return { skip: 'currency', externalId }
  const blocks = stringList(g.countryBlocks).map((c) => c.toUpperCase())
  if (blocks.includes(opts.country.toUpperCase())) return { skip: 'country', externalId }
  const releaseAt = str(g.releaseAt)
  if (releaseAt && new Date(releaseAt).getTime() > (opts.now ?? new Date()).getTime()) return { skip: 'unreleased', externalId }

  const name = fullName.slice(0, GAME_NAME_MAX)
  const category = pgaMainCategory(g.gameType)
  const thumb = str(g.thumbnailUrl)
  return {
    externalId,
    name,
    slug: (kebabCase(name) || kebabCase(gameCode) || 'game').slice(0, GAME_SLUG_MAX),
    vendorName: providerNames.get(providerId) ?? providerId.slice(0, VENDOR_NAME_MAX),
    vendorSlug,
    mainCategory: category.main,
    gameType: str(g.gameType),
    gameTypeKnown: category.known,
    thumbnailUrl: thumb && thumb.length <= URL_MAX ? thumb : null,
    rtp: pickPgaRtp(g.rtp),
    // `gameType` is read by the admin's "Generate categories" keyword mapper.
    features: {
      gameType: str(g.gameType),
      pgaGameCode: gameCode,
      pgaProviderId: providerId,
      devices: stringList(g.devices),
      freegame: g.freegame === true,
      freespin: g.freespin === true,
      buyFeature: g.buyFeature === true,
      hasJackpot: g.hasJackpot === true,
    },
  }
}

/** A saved catalogue (`--file`) is either an array of rows or one `/games` answer `{ rows }`. */
export function readPgaCatalogueFile(parsed: unknown): { games: Record<string, unknown>[]; providers: Record<string, unknown>[] } {
  const asRows = (v: unknown) =>
    Array.isArray(v) ? v.filter((g): g is Record<string, unknown> => !!g && typeof g === 'object' && !Array.isArray(g)) : null
  const direct = asRows(parsed)
  if (direct) return { games: direct, providers: [] }
  if (parsed && typeof parsed === 'object') {
    const games = asRows((parsed as { rows?: unknown; games?: unknown }).games) ?? asRows((parsed as { rows?: unknown }).rows)
    if (games) return { games, providers: asRows((parsed as { providers?: unknown }).providers) ?? [] }
  }
  throw new Error('Catalogue file must hold an array of games, or an object with a "games" or "rows" array.')
}
