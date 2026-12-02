/**
 * QTech game catalogue: the pure half of `scripts/seedQtechCasino.ts` (no database, no network).
 *
 * A QTech `/v2/games` item looks like
 *   { id: 'EVO-crazytime', name: 'Crazy Time', provider: { id: 'EVO', name: 'Evolution Gaming' },
 *     category: 'LIVECASINO/GAME_SHOW/...', images: [{ type: 'logo-square', url }], rtp: 96.08,
 *     volatility: { id: 'H', name: 'High' }, features: [...] }
 * and becomes one `casino_games` row under the QTech API provider.
 */

export type CasinoMainCategory = 'live_casino' | 'casino' | 'slots'

export const QTECH_PROVIDER_KEY = 'qtechcasino'
export const QTECH_PROVIDER_NAME = 'QTech'
/** QTech caps `size` at 1000; at the cap a ~12k catalogue is ~12 requests. */
export const QTECH_PAGE_SIZE = 1000

/**
 * QTech vendors get their own `casino_vendors` rows, slug `qt-<kebab(provider.name)>`.
 *
 * `casino_vendors` is global by slug. GMAG uses short codes (`evog`, `pp`, `bgaming`) and GAP uses
 * kebab(name) (`evolution-gaming`), so a bare kebab(name) would silently land QTech games on another
 * aggregator's vendor row whenever two names slugify alike. That row is then shared, and every vendor
 * rule follows it: the admin vendor list hides a vendor when ANY of its games belongs to a provider
 * switched off for the tenant (casinoRepo listCasinoVendorsWithSettingsDb), so QTech's default-off
 * would hide that GMAG/GAP vendor too; a tenant's vendor toggle and the Super Admin vendor override
 * would switch both aggregators at once; and each seed would rename the row to its own spelling.
 * The prefix keeps every QTech vendor apart. The display name stays QTech's own, so the player sees
 * "Evolution Gaming", and the player name filter (by vendor name) still matches both rows.
 */
export const QTECH_VENDOR_SLUG_PREFIX = 'qt-'

const VENDOR_NAME_MAX = 120
const VENDOR_SLUG_MAX = 160
const GAME_NAME_MAX = 200
const GAME_SLUG_MAX = 200
const EXTERNAL_ID_MAX = 128
const URL_MAX = 1000
const VOLATILITY_MAX = 32

/**
 * QTech game types (the middle segment of "channel/type/model") -> our three tabs.
 * GAME_SHOW is a live-dealer product, so it lives with live casino. Anything else is `casino`.
 */
const GAME_TYPE_MAP: Record<string, CasinoMainCategory> = {
  SLOT: 'slots',
  LIVECASINO: 'live_casino',
  GAME_SHOW: 'live_casino',
  TABLEGAME: 'casino',
  VIDEOPOKER: 'casino',
  BINGO: 'casino',
  CRASH: 'casino',
  INSTANTWIN: 'casino',
  SCRATCHCARD: 'casino',
  LOTTERY: 'casino',
  CASUALGAME: 'casino',
  SHOOTING: 'casino',
  ESPORTS: 'casino',
  SPORTS: 'casino',
  VIRTUAL_SPORTS: 'casino',
  VIRTUALGAME: 'casino',
}

export function str(v: unknown): string | null {
  if (v === null || v === undefined) return null
  if (typeof v === 'object') return null
  const s = String(v).trim()
  return s === '' ? null : s
}

/** `{ id, name }` objects are everywhere in the QTech payload; read one field, or the plain value. */
const idOf = (v: unknown): string | null =>
  v && typeof v === 'object' ? str((v as { id?: unknown }).id) : str(v)
const nameOf = (v: unknown): string | null =>
  v && typeof v === 'object' ? str((v as { name?: unknown }).name) : str(v)

export function kebabCase(input: string): string {
  return String(input || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/**
 * Main category from the "channel/type/model" path. The type decides; LIVECASINO as the channel
 * also means live (a live title may be filed under either segment). A one-segment path is read as
 * the type. `known` is false when the type is not in GAME_TYPE_MAP (the run reports those by name).
 */
export function readQtechCategory(categoryPath: unknown): { type: string | null; main: CasinoMainCategory; known: boolean } {
  const path = str(categoryPath)
  if (!path) return { type: null, main: 'casino', known: false }
  const parts = path.toUpperCase().split('/').map((p) => p.trim()).filter(Boolean)
  const channel = parts.length > 1 ? parts[0] : undefined
  const type = parts.length > 1 ? parts[1] : parts[0]
  if (channel === 'LIVECASINO' || type === 'LIVECASINO') return { type: type ?? channel ?? null, main: 'live_casino', known: true }
  const hit = type ? GAME_TYPE_MAP[type] : undefined
  if (hit) return { type: type ?? null, main: hit, known: true }
  return { type: type ?? channel ?? path, main: 'casino', known: false }
}

export function qtechMainCategory(categoryPath: unknown): CasinoMainCategory {
  return readQtechCategory(categoryPath).main
}

/** Square logo first (the shape the game grid renders), then round logo, then banner, then any image. */
export function pickQtechThumbnail(images: unknown): string | null {
  if (!Array.isArray(images)) return null
  const imgs = images.filter((i): i is Record<string, unknown> => !!i && typeof i === 'object')
  const usable = (i: Record<string, unknown> | undefined) => {
    const url = str(i?.url)
    return url && url.length <= URL_MAX ? url : null
  }
  for (const want of ['logo-square', 'logo-round', 'banner']) {
    for (const img of imgs) {
      if (str(img.type)?.toLowerCase() !== want) continue
      const url = usable(img)
      if (url) return url
    }
  }
  for (const img of imgs) {
    const url = usable(img)
    if (url) return url
  }
  return null
}

/** `rtp` is a decimal percentage; numeric(5,2) wants a plain string. Kept only when 0 < rtp <= 100. */
export function pickQtechRtp(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '' || typeof raw === 'object') return null
  const n = Number(String(raw).trim().replace('%', ''))
  if (!Number.isFinite(n) || n <= 0 || n > 100) return null
  return n.toFixed(2)
}

/** See QTECH_VENDOR_SLUG_PREFIX. Null when the name has no slug-able character. */
export function qtechVendorSlug(vendorName: string): string | null {
  const k = kebabCase(vendorName)
  if (!k) return null
  return `${QTECH_VENDOR_SLUG_PREFIX}${k}`.slice(0, VENDOR_SLUG_MAX).replace(/-+$/, '')
}

/** Same convention as the GAP/GMAG seeds: the slug is the kebab-cased name (no unique index on it). */
export function buildQtechGameSlug(name: string, externalId: string): string {
  return (kebabCase(name) || kebabCase(externalId) || 'game').slice(0, GAME_SLUG_MAX)
}

/**
 * Next page URL from a `/v2/games` page's `links`, or null on the last page.
 * An absolute href is used as is. A rooted href ("/v2/games?cursor=..") is joined to the base URL
 * (as the reference sync does) unless it already carries the base's own path prefix; a bare relative
 * href resolves against the base.
 */
export function resolveQtechNextUrl(baseUrl: string, links: unknown): string | null {
  if (!Array.isArray(links)) return null
  const next = links.find((l) => !!l && typeof l === 'object' && str((l as { rel?: unknown }).rel)?.toLowerCase() === 'next') as
    | { href?: unknown }
    | undefined
  const href = str(next?.href)
  if (!href) return null
  if (/^https?:\/\//i.test(href)) return href
  const base = new URL(baseUrl.replace(/\/+$/, '') + '/')
  const basePath = base.pathname.replace(/\/+$/, '')
  if (href.startsWith('/')) {
    if (basePath && !href.startsWith(basePath + '/')) return `${base.origin}${basePath}${href}`
    return `${base.origin}${href}`
  }
  return new URL(href, base).toString()
}

export interface QtechGameRow {
  externalId: string
  name: string
  slug: string
  vendorName: string
  vendorSlug: string
  mainCategory: CasinoMainCategory
  /** QTech's own type (e.g. CRASH), for the run report only. */
  qtType: string | null
  qtTypeKnown: boolean
  thumbnailUrl: string | null
  rtp: string | null
  volatility: string | null
  features: unknown
}

export function mapQtechGame(g: Record<string, unknown>): QtechGameRow | { error: string } {
  const externalId = str(g.id)
  if (!externalId) return { error: 'no id' }
  if (externalId.length > EXTERNAL_ID_MAX) return { error: `id longer than ${EXTERNAL_ID_MAX} (${externalId.slice(0, 40)}...)` }
  const fullName = str(g.name)
  if (!fullName) return { error: `no name (id ${externalId})` }
  // `provider` is an object { id, name }; reading it as a string would give "[object Object]".
  const vendorRaw = nameOf(g.provider) ?? idOf(g.provider)
  if (!vendorRaw) return { error: `no provider (id ${externalId})` }
  const vendorName = vendorRaw.slice(0, VENDOR_NAME_MAX)
  const vendorSlug = qtechVendorSlug(vendorName)
  if (!vendorSlug) return { error: `provider name has no letters or digits (id ${externalId})` }
  const name = fullName.slice(0, GAME_NAME_MAX)
  const category = readQtechCategory(g.category)
  return {
    externalId,
    name,
    slug: buildQtechGameSlug(name, externalId),
    vendorName,
    vendorSlug,
    mainCategory: category.main,
    qtType: category.type,
    qtTypeKnown: category.known,
    thumbnailUrl: pickQtechThumbnail(g.images),
    rtp: pickQtechRtp(g.rtp),
    // `volatility` is { id: "H", name: "High" }; the id is the short code.
    volatility: idOf(g.volatility)?.slice(0, VOLATILITY_MAX) ?? null,
    features: g.features ?? null,
  }
}

/** A saved catalogue (`--file`) is either an array of games or one `/v2/games` page `{ items }`. */
export function readQtechCatalogueFile(parsed: unknown): Record<string, unknown>[] {
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)
      ? (parsed as { items: unknown[] }).items
      : null
  if (!list) throw new Error('Catalogue file must hold an array of games or an object with an "items" array.')
  return list.filter((g): g is Record<string, unknown> => !!g && typeof g === 'object' && !Array.isArray(g))
}
