/**
 * Sync the PGA (Power Game Aggregator) game catalogue into `casino_games` (API provider key 'pgacasino').
 *
 * Usage (from shared/):
 *   npm run seed:pga-casino -- --dry-run                       fetch + mapping report, writes nothing
 *   npm run seed:pga-casino                                    real sync
 *   npm run seed:pga-casino -- --limit 50                      only the first 50 games
 *   npm run seed:pga-casino -- --file pga.json --dry-run       read a saved catalogue instead of calling PGA
 *   npm run seed:pga-casino -- --deactivate-missing            also switch off PGA games PGA no longer lists
 *   npm run seed:pga-casino -- --delete-missing                also REMOVE PGA games PGA no longer lists (a move
 *                                                              from the staging catalogue to production): a game
 *                                                              no bet points at is deleted with its settings and
 *                                                              category links; a game with bets is switched off
 *   npm run seed:pga-casino -- --save pga.json                 keep the fetched catalogue as a file
 *
 * Env: PGA_API_BASE_URL, PGA_SITE_ID, PGA_API_KEY, PGA_API_SECRET (not needed with --file); optional
 * PGA_COUNTRY (default IN) and PGA_CURRENCY (default INR). DATABASE_URL for a real run only: a
 * --dry-run never opens the database.
 *
 * Skipped, with a count in the report: games not offered in PGA_CURRENCY, games whose provider
 * contract blocks PGA_COUNTRY (the launch would refuse them: on the staging site every Pragmatic
 * Play Asia game blocks IN), games with a future release time, and non-Latin names (same rule as
 * the other seeds). A re-run picks up anything that has since become available.
 *
 * What a real run writes (src/casino/pgaCatalogueSync.ts), all idempotent: the provider row, PGA
 * switched OFF for every whitelabel without a setting (before any game exists), vendors `pga-<id>`,
 * games upserted on (api_provider_id, external_id) without touching is_active, optional soft
 * deactivation or removal of unlisted games, and per-whitelabel game rows for missing pairs.
 *
 * PGA allow-lists the caller's IP: run it from a server PGA has on its list.
 */
import './loadEnv.js'
import { readFileSync, writeFileSync } from 'node:fs'
import { isLatinGameName } from './gameNameUtils.js'
import { pgaListAll, pgaPost, type PgaApiConfig } from '../src/casino/pgaApi.js'
import { mapPgaGame, pgaGameCodeFromExternalId, readPgaCatalogueFile, readPgaProviders, type PgaGameRow } from '../src/casino/pgaCatalogue.js'
import { syncPgaCatalogue } from '../src/casino/pgaCatalogueSync.js'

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
const DELETE_MISSING = hasFlag('delete-missing')
const FULL_FILE = hasFlag('full-file')
const FROM_FILE = argValue('file')
const SAVE_TO = argValue('save')
const LIMIT_RAW = argValue('limit')
const LIMIT = LIMIT_RAW === undefined ? 0 : Number(LIMIT_RAW)
const COUNTRY = (process.env.PGA_COUNTRY?.trim() || 'IN').toUpperCase()
const CURRENCY = (process.env.PGA_CURRENCY?.trim() || 'INR').toUpperCase()

function assertArgsAreSafe(): void {
  if (LIMIT_RAW !== undefined && (!Number.isInteger(LIMIT) || LIMIT <= 0)) {
    throw new Error(`--limit must be a positive whole number (got "${LIMIT_RAW}")`)
  }
  if (!DEACTIVATE_MISSING && !DELETE_MISSING) return
  const flag = DELETE_MISSING ? '--delete-missing' : '--deactivate-missing'
  const effect = DELETE_MISSING ? 'remove or switch off' : 'switch off'
  if (LIMIT) throw new Error(`${flag} cannot be combined with --limit: the truncated list would ${effect} the rest of the catalogue.`)
  if (FROM_FILE && !FULL_FILE) {
    throw new Error(`${flag} with --file would ${effect} every game the file does not list. Add --full-file to confirm the file holds the complete PGA catalogue.`)
  }
}

function pgaConfig(): PgaApiConfig {
  const baseUrl = process.env.PGA_API_BASE_URL?.trim()
  const siteId = process.env.PGA_SITE_ID?.trim()
  const keyId = process.env.PGA_API_KEY?.trim()
  const secret = process.env.PGA_API_SECRET?.trim()
  if (!baseUrl || !siteId || !keyId || !secret) {
    throw new Error('PGA_API_BASE_URL, PGA_SITE_ID, PGA_API_KEY and PGA_API_SECRET must be set in shared/.env (or use --file).')
  }
  return { baseUrl, siteId, keyId, secret }
}

async function fetchCatalogue(): Promise<{ games: Record<string, unknown>[]; providers: Record<string, unknown>[] }> {
  const config = pgaConfig()
  const prov = await pgaPost(config, 'providers', {}, { timeoutMs: 30_000 })
  if (prov.kind === 'failure') throw new Error(`PGA /providers failed: ${prov.error}`)
  if (prov.body.code !== 'OK') {
    const ip = typeof prov.body.ip === 'string' ? ` (source IP seen by PGA: ${prov.body.ip})` : ''
    throw new Error(`PGA /providers answered ${prov.body.code}${ip}`)
  }
  const providers = Array.isArray(prov.body.rows) ? (prov.body.rows as Record<string, unknown>[]) : []
  console.log(`   ${providers.length} providers`)
  const games = await pgaListAll(config, 'games', {}, { onPage: (page, n) => console.log(`   page ${page}: ${n} games`) })
  return { games: LIMIT ? games.slice(0, LIMIT) : games, providers }
}

function countBy<T>(list: T[], key: (t: T) => string): Record<string, number> {
  const out: Record<string, number> = {}
  for (const t of list) out[key(t)] = (out[key(t)] ?? 0) + 1
  return out
}

async function main() {
  assertArgsAreSafe()
  console.log('PGA casino catalogue sync')
  console.log(
    `Mode: ${DRY_RUN ? 'DRY RUN (no writes)' : 'LIVE'}${FROM_FILE ? `  source: ${FROM_FILE}` : '  source: PGA API'}` +
      `${LIMIT ? `  limit: ${LIMIT}` : ''}${DELETE_MISSING ? '  +delete-missing' : DEACTIVATE_MISSING ? '  +deactivate-missing' : ''}  currency ${CURRENCY}, country ${COUNTRY}\n`,
  )

  console.log('1) Reading the catalogue...')
  let catalogue: { games: Record<string, unknown>[]; providers: Record<string, unknown>[] }
  if (FROM_FILE) {
    catalogue = readPgaCatalogueFile(JSON.parse(readFileSync(FROM_FILE, 'utf8')))
    if (LIMIT) catalogue.games = catalogue.games.slice(0, LIMIT)
    console.log(`   ${catalogue.games.length} games read from file.`)
  } else {
    catalogue = await fetchCatalogue()
    console.log(`   ${catalogue.games.length} games fetched from PGA.`)
  }
  if (SAVE_TO) {
    writeFileSync(SAVE_TO, JSON.stringify(catalogue, null, 2))
    console.log(`   Catalogue saved to ${SAVE_TO}`)
  }
  if (catalogue.games.length === 0) {
    console.log('\n   Nothing returned: stopping before touching the database.')
    return
  }

  console.log('\n2) Mapping to casino_games...')
  const providerNames = readPgaProviders(catalogue.providers)
  const byId = new Map<string, PgaGameRow>()
  const rejected: string[] = []
  const skipped: Array<{ reason: string; externalId: string }> = []
  for (const raw of catalogue.games) {
    const m = mapPgaGame(raw, providerNames, { currency: CURRENCY, country: COUNTRY })
    if ('error' in m) { rejected.push(m.error); continue }
    if ('skip' in m) { skipped.push({ reason: m.skip, externalId: m.externalId }); continue }
    if (!isLatinGameName(m.name)) { skipped.push({ reason: 'non-Latin name', externalId: m.externalId }); continue }
    byId.set(m.externalId, m)
  }
  const mapped = [...byId.values()]
  console.log(`   ${mapped.length} mapped, ${rejected.length} rejected, ${skipped.length} skipped.`)
  if (rejected.length) console.log(`   Rejected (first 10): ${rejected.slice(0, 10).join('; ')}`)
  if (skipped.length) {
    console.log(`   Skipped by reason: ${JSON.stringify(countBy(skipped, (s) => s.reason))}`)
    const byProvider = countBy(skipped.filter((s) => s.reason === 'country'), (s) => (pgaGameCodeFromExternalId(s.externalId) ?? s.externalId).split('_')[0] ?? '?')
    if (Object.keys(byProvider).length) console.log(`   Blocked for ${COUNTRY} (by gameCode prefix): ${JSON.stringify(byProvider)}`)
  }
  const unknownTypes = countBy(mapped.filter((g) => !g.gameTypeKnown), (g) => g.gameType ?? '(none)')
  if (Object.keys(unknownTypes).length) console.log(`   PGA game types not in the mapping (imported as casino): ${JSON.stringify(unknownTypes)}`)
  const vendors = new Map(mapped.map((g) => [g.vendorSlug, g.vendorName]))
  console.log(`   ${vendors.size} vendors; by tab ${JSON.stringify(countBy(mapped, (g) => g.mainCategory))}`)
  console.log(`   with thumbnail ${mapped.filter((g) => g.thumbnailUrl).length}, with rtp ${mapped.filter((g) => g.rtp).length}`)

  if (DRY_RUN) {
    console.log('\n   Sample rows:')
    for (const g of mapped.slice(0, 5)) console.log(`     ${JSON.stringify({ ...g, features: undefined })}`)
    console.log('\n   Vendors (slug -> name):')
    for (const [slug, name] of vendors.entries()) console.log(`     ${slug} -> ${name}`)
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
    const r = await syncPgaCatalogue(db, mapped, {
      deactivateMissing: DEACTIVATE_MISSING,
      deleteMissing: DELETE_MISSING,
      log: (line) => console.log(`   ${line}`),
    })
    console.log(`   inserted ${r.inserted}, updated ${r.updated}, skipped ${r.skipped.length}`)
    if (r.skipped.length) console.log(`   Skipped (first 5): ${r.skipped.slice(0, 5).join('; ')}`)
    if (DELETE_MISSING) console.log(`   ${r.deleted} game(s) PGA no longer lists REMOVED (none had a bet); ${r.deactivated} with bets kept and set inactive.`)
    else if (DEACTIVATE_MISSING) console.log(`   ${r.deactivated} game(s) PGA no longer lists set inactive.`)
    console.log(`   ${r.tenantGameRowsAdded} new per-whitelabel game row(s); existing rows unchanged`)
    if (r.switchedOff.length) console.log(`   PGA switched OFF for: ${r.switchedOff.join(', ')}`)
    console.log('\nDone.')
    console.log(`   PGA games ${r.before.games} -> ${r.after.games} (active ${r.before.active} -> ${r.after.active}), ${r.vendors} vendors`)
    console.log('   PGA stays OFF on each whitelabel until an admin enables it in Casino -> Providers.')
  } finally {
    await pool.end()
  }
}

// exitCode, not process.exit(): on Windows, exiting while fetch's keep-alive sockets close aborts Node.
main()
  .then(() => { process.exitCode = 0 })
  .catch((err: unknown) => {
    console.error('\nPGA sync failed:', err instanceof Error ? err.message : String(err))
    process.exitCode = 1
  })
