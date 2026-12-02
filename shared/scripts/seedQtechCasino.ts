/**
 * Sync the QTech casino game catalogue into `casino_games` (API provider key 'qtechcasino').
 *
 * Usage (from shared/):
 *   npm run seed:qtech-casino -- --dry-run                       fetch + mapping report, writes nothing
 *   npm run seed:qtech-casino                                    real sync
 *   npm run seed:qtech-casino -- --limit 50                      only the first 50 games
 *   npm run seed:qtech-casino -- --file games.json --dry-run     read a saved catalogue instead of calling QTech
 *   npm run seed:qtech-casino -- --deactivate-missing            also switch off QTech games QTech no longer lists
 *   npm run seed:qtech-casino -- --file games.json --deactivate-missing --full-file
 *   npm run seed:qtech-casino -- --save games.json               keep the fetched catalogue as a file
 *
 * Env: QT_API_BASE_URL, QT_USERNAME, QT_PASSWORD (not needed with --file); optional QT_TIME_ZONE
 * (default Asia/Kolkata) and QT_SEED_DELAY_MS (pause between pages, default 400). DATABASE_URL for a
 * real run only: a --dry-run never opens the database.
 *
 * What a real run writes (src/casino/qtechCatalogueSync.ts), all of it idempotent:
 *   1. the provider row (key 'qtechcasino', name 'QTech'); its last_sync_at is stamped at the end;
 *   2. QTech switched OFF (whitelabel_casino_provider_settings enabled=false) for every whitelabel that
 *      has no row for it yet. This runs BEFORE any game is written, so no game is ever visible on a
 *      whitelabel that nobody enabled QTech for. A row an admin set (on or off) is never touched;
 *   3. vendors, slug `qt-<name>` (see QTECH_VENDOR_SLUG_PREFIX for why they never merge into GMAG/GAP rows);
 *   4. games, upserted on (api_provider_id, external_id). A re-sync refreshes name, slug, vendor and tab,
 *      never blanks thumbnail / rtp / volatility / features / demo_url / table_id (COALESCE), and never
 *      writes is_active, so a game an admin switched off stays off;
 *   5. with --deactivate-missing, QTech games absent from this catalogue get is_active = false (soft);
 *   6. per-whitelabel game rows (enabled=true) for (tenant, QTech game) pairs that have none, so the
 *      admin's Casino Management shows the games as on once the provider is enabled. They cannot
 *      override the provider row: every player read and launch checks provider, vendor and game
 *      settings separately and refuses on any enabled=false. Existing rows are never changed.
 *
 * The QTech API is IP-whitelisted: run on the whitelisted server, or capture there with --save and
 * import elsewhere with --file.
 */
import './loadEnv.js'
import { readFileSync, writeFileSync } from 'node:fs'
import { isLatinGameName } from './gameNameUtils.js'
import {
  QTECH_PAGE_SIZE,
  mapQtechGame,
  readQtechCatalogueFile,
  resolveQtechNextUrl,
  type QtechGameRow,
} from '../src/casino/qtechCatalogue.js'
import { syncQtechCatalogue } from '../src/casino/qtechCatalogueSync.js'

const RETRY_BACKOFF_MS = [2000, 5000, 10000]
/** Guard against a cursor that never ends. 12k games at 1000 per page is ~12 pages. */
const MAX_PAGES = 500

/* ── args ─────────────────────────────────────────────────────────────── */
const argv = process.argv.slice(2)
const hasFlag = (name: string) => argv.includes(`--${name}`)
function argValue(name: string): string | undefined {
  const eqForm = argv.find((a) => a.startsWith(`--${name}=`))
  if (eqForm) return eqForm.slice(name.length + 3)
  const i = argv.indexOf(`--${name}`)
  if (i >= 0) {
    const v = argv[i + 1]
    if (v === undefined || v.startsWith('--')) throw new Error(`--${name} needs a value`)
    return v
  }
  return undefined
}

const DRY_RUN = hasFlag('dry-run')
const DEACTIVATE_MISSING = hasFlag('deactivate-missing')
const FULL_FILE = hasFlag('full-file')
const FROM_FILE = argValue('file')
const SAVE_TO = argValue('save')
const LIMIT_RAW = argValue('limit')
const LIMIT = LIMIT_RAW === undefined ? 0 : Number(LIMIT_RAW)
const PAGE_DELAY_MS = Math.max(0, Number(process.env.QT_SEED_DELAY_MS ?? 400) || 0)

function assertArgsAreSafe(): void {
  if (LIMIT_RAW !== undefined && (!Number.isInteger(LIMIT) || LIMIT <= 0)) {
    throw new Error(`--limit must be a positive whole number (got "${LIMIT_RAW}")`)
  }
  if (!DEACTIVATE_MISSING) return
  // --deactivate-missing switches off every QTech game absent from this run's list, and switching
  // back on is manual, so the list must be the whole catalogue.
  if (LIMIT) {
    throw new Error('--deactivate-missing cannot be combined with --limit: the truncated list would switch off the rest of the catalogue.')
  }
  if (FROM_FILE && !FULL_FILE) {
    throw new Error('--deactivate-missing with --file switches off every game the file does not list. Add --full-file to confirm the file holds the complete QTech catalogue.')
  }
}

/* ── QTech fetch ──────────────────────────────────────────────────────── */
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Path only: the token URL carries the password in its query string and must never be printed. */
const safePath = (url: string) => {
  try { return new URL(url).pathname } catch { return '(url)' }
}

async function fetchWithRetry(url: string, init: RequestInit): Promise<Response> {
  let lastErr: Error | null = null
  for (let attempt = 0; attempt <= RETRY_BACKOFF_MS.length; attempt++) {
    if (attempt > 0) {
      const wait = RETRY_BACKOFF_MS[attempt - 1] ?? 10000
      console.log(`   retry ${attempt}/${RETRY_BACKOFF_MS.length} for ${safePath(url)} in ${wait / 1000}s`)
      await sleep(wait)
    }
    try {
      const res = await fetch(url, init)
      if (!res.ok && res.status >= 500 && attempt < RETRY_BACKOFF_MS.length) continue
      return res
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err))
      if (attempt >= RETRY_BACKOFF_MS.length) {
        throw new Error(`${lastErr.message} (${safePath(url)}). The QTech API is IP-whitelisted: run this on the whitelisted server, or capture there with --save and import with --file.`)
      }
    }
  }
  throw lastErr ?? new Error('fetch failed after retries')
}

function qtEnv() {
  const baseUrl = process.env.QT_API_BASE_URL?.trim().replace(/\/+$/, '')
  const username = process.env.QT_USERNAME?.trim()
  const password = process.env.QT_PASSWORD
  if (!baseUrl || !username || !password) {
    throw new Error('QT_API_BASE_URL, QT_USERNAME and QT_PASSWORD must be set (or use --file).')
  }
  return { baseUrl, username, password }
}

async function getToken(baseUrl: string, username: string, password: string): Promise<string> {
  const url =
    `${baseUrl}/v1/auth/token?grant_type=password&response_type=token` +
    `&username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`
  const res = await fetchWithRetry(url, { method: 'POST', headers: { Accept: 'application/json' } })
  if (!res.ok) throw new Error(`QTech auth failed: ${res.status} ${(await res.text()).slice(0, 200)}`)
  const data = (await res.json()) as { access_token?: unknown }
  if (typeof data.access_token !== 'string' || !data.access_token) throw new Error('QTech auth answered without an access_token')
  return data.access_token
}

/** Walk `/v2/games` through its `next` links. */
async function fetchCatalogue(): Promise<Record<string, unknown>[]> {
  const { baseUrl, username, password } = qtEnv()
  const token = await getToken(baseUrl, username, password)
  // Without Time-Zone QTech answers in Asia/Shanghai.
  const headers = {
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
    'Accept-Language': 'en-US',
    'Time-Zone': process.env.QT_TIME_ZONE?.trim() || 'Asia/Kolkata',
  }
  const all: Record<string, unknown>[] = []
  const visited = new Set<string>()
  let next: string | null = `${baseUrl}/v2/games?size=${QTECH_PAGE_SIZE}`
  let page = 0
  while (next) {
    if (visited.has(next)) throw new Error(`QTech returned the same next link twice (${safePath(next)}); stopping.`)
    if (page >= MAX_PAGES) throw new Error(`More than ${MAX_PAGES} pages; stopping.`)
    visited.add(next)
    if (page > 0 && PAGE_DELAY_MS > 0) await sleep(PAGE_DELAY_MS)
    const res = await fetchWithRetry(next, { method: 'GET', headers })
    if (!res.ok) throw new Error(`QTech game list failed: ${res.status} ${(await res.text()).slice(0, 200)}`)
    const data = (await res.json()) as { items?: unknown; links?: unknown }
    const items = Array.isArray(data.items)
      ? data.items.filter((g): g is Record<string, unknown> => !!g && typeof g === 'object' && !Array.isArray(g))
      : []
    all.push(...items)
    page++
    console.log(`   page ${page}: ${items.length} games (${all.length} so far)`)
    if (LIMIT && all.length >= LIMIT) break
    next = items.length ? resolveQtechNextUrl(baseUrl, data.links) : null
  }
  return LIMIT ? all.slice(0, LIMIT) : all
}

/* ── report ───────────────────────────────────────────────────────────── */
function countBy<T>(list: T[], key: (t: T) => string): Record<string, number> {
  const out: Record<string, number> = {}
  for (const t of list) out[key(t)] = (out[key(t)] ?? 0) + 1
  return out
}

/* ── main ─────────────────────────────────────────────────────────────── */
async function main() {
  assertArgsAreSafe()
  console.log('QTech casino catalogue sync')
  console.log(
    `Mode: ${DRY_RUN ? 'DRY RUN (no writes)' : 'LIVE'}` +
      `${FROM_FILE ? `  source: ${FROM_FILE}` : '  source: QTech API'}${LIMIT ? `  limit: ${LIMIT}` : ''}` +
      `${DEACTIVATE_MISSING ? '  +deactivate-missing' : ''}\n`,
  )

  console.log('1) Reading the catalogue...')
  let items: Record<string, unknown>[]
  if (FROM_FILE) {
    items = readQtechCatalogueFile(JSON.parse(readFileSync(FROM_FILE, 'utf8')))
    if (LIMIT) items = items.slice(0, LIMIT)
    console.log(`   ${items.length} games read from file.`)
  } else {
    items = await fetchCatalogue()
    console.log(`   ${items.length} games fetched from QTech.`)
  }
  if (SAVE_TO) {
    writeFileSync(SAVE_TO, JSON.stringify({ items }, null, 2))
    console.log(`   Catalogue saved to ${SAVE_TO}`)
  }
  if (items.length === 0) {
    console.log('\n   Nothing returned: stopping before touching the database.')
    return
  }

  console.log('\n2) Mapping to casino_games...')
  const byId = new Map<string, QtechGameRow>()
  const rejected: string[] = []
  let nonLatin = 0
  for (const raw of items) {
    const m = mapQtechGame(raw)
    if ('error' in m) { rejected.push(m.error); continue }
    // Same rule as the GAP/GMAG seeds: the player panel is Latin-only.
    if (!isLatinGameName(m.name)) { nonLatin++; continue }
    byId.set(m.externalId, m) // a duplicate id in the payload: the last one wins
  }
  const mapped = [...byId.values()]
  console.log(`   ${mapped.length} mapped, ${rejected.length} rejected, ${nonLatin} skipped (non-Latin name).`)
  if (rejected.length) console.log(`   Rejected (first 10): ${rejected.slice(0, 10).join('; ')}`)
  const unknownTypes = countBy(mapped.filter((g) => !g.qtTypeKnown), (g) => g.qtType ?? '(no category)')
  if (Object.keys(unknownTypes).length) {
    console.log(`   QTech types not in the mapping (imported as casino): ${JSON.stringify(unknownTypes)}`)
  }
  const vendors = new Map(mapped.map((g) => [g.vendorSlug, g.vendorName]))
  console.log(`   ${vendors.size} vendors; by tab ${JSON.stringify(countBy(mapped, (g) => g.mainCategory))}`)
  console.log(`   with thumbnail ${mapped.filter((g) => g.thumbnailUrl).length}, with rtp ${mapped.filter((g) => g.rtp).length}, with volatility ${mapped.filter((g) => g.volatility).length}`)

  if (DRY_RUN) {
    console.log('\n   Sample rows:')
    for (const g of mapped.slice(0, 5)) {
      const { features: _features, qtTypeKnown: _known, ...row } = g
      console.log(`     ${JSON.stringify(row)}`)
    }
    console.log('\n   Vendors (slug -> name):')
    for (const [slug, name] of [...vendors.entries()].slice(0, 20)) console.log(`     ${slug} -> ${name}`)
    if (vendors.size > 20) console.log(`     ... and ${vendors.size - 20} more`)
    console.log('\nDry run: nothing written (the database was not opened).')
    return
  }
  if (mapped.length === 0) {
    console.log('\n   No usable game: stopping before touching the database.')
    return
  }

  console.log('\n3) Writing provider, default-off settings, vendors and games...')
  const { db, pool } = await import('../src/db/client.js')
  try {
    const r = await syncQtechCatalogue(db, mapped, { deactivateMissing: DEACTIVATE_MISSING, log: (line) => console.log(`   ${line}`) })
    console.log(`   inserted ${r.inserted}, updated ${r.updated}, skipped ${r.skipped.length}`)
    if (r.skipped.length) console.log(`   Skipped (first 5): ${r.skipped.slice(0, 5).join('; ')}`)
    if (DEACTIVATE_MISSING) console.log(`   ${r.deactivated} game(s) QTech no longer lists set inactive (switching back on is manual: Casino Management, core mode).`)
    console.log(`   ${r.tenantGameRowsAdded} new per-whitelabel game row(s); existing rows unchanged`)
    if (r.switchedOff.length) console.log(`   QTech switched OFF for: ${r.switchedOff.join(', ')}`)
    console.log('\nDone.')
    console.log(`   QTech games ${r.before.games} -> ${r.after.games} (active ${r.before.active} -> ${r.after.active}), ${r.vendors} vendors`)
    console.log('   QTech stays OFF on each whitelabel until an admin enables it in Casino -> Providers.')
  } finally {
    await pool.end()
  }
}

// exitCode, not process.exit(): on Windows, exiting while fetch's keep-alive sockets close aborts Node
// ("Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)"). The pool is ended in main, so the
// process ends by itself once those sockets time out (a few seconds).
main()
  .then(() => { process.exitCode = 0 })
  .catch((err: unknown) => {
    console.error('\nQTech sync failed:', err instanceof Error ? err.message : String(err))
    process.exitCode = 1
  })
