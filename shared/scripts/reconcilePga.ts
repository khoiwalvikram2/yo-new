/**
 * Reconcile GW's PGA wallet with PGA's own records (guide §3.4 /transactions, §3.5 /rounds, §3.6
 * /reports/hourly, §3.10 /promotions; checklist §9 cases 19-21). Read-only on both sides: it only
 * SELECTs from our database and only calls PGA's query endpoints.
 *
 * Usage (from shared/):
 *   npm run pga:reconcile                                    the last complete hour, once it is 15 minutes old (§3.6)
 *   npm run pga:reconcile -- --hours 24                      the last 24 complete hours
 *   npm run pga:reconcile -- --from 2026-12-05T10:00:00Z --to 2026-12-05T12:00:00Z
 *   npm run pga:reconcile -- --skip rounds,hourly            leave checks out (transactions, rounds, hourly)
 *   npm run pga:reconcile -- --json                          the full result as JSON
 *
 * Exit code 1 when anything disagrees at error level, or the run itself failed; 0 otherwise.
 *
 * Env (shared/.env): PGA_API_BASE_URL, PGA_SITE_ID, PGA_API_KEY, PGA_API_SECRET, DATABASE_URL.
 * PGA allow-lists the caller's IP: run it from a server PGA has on its list.
 *
 * What it compares (rules in src/casino/pgaReconcile.ts):
 *  - transactions: every PGA funds item ingested in the range against our receipt for that txId
 *    (exists, answered OK, same amounts, rollbacks on both sides), and every receipt we answered OK
 *    is listed by PGA in /transactions or /promotions. PGA's feeds are fetched with a margin
 *    (60 minutes before, 5 after), so a callback re-delivered a while after PGA ingested it still
 *    matches;
 *  - rounds: PGA's valid bet / win and status per round against our casino_bets row;
 *  - hourly: PGA's hourly valid bet / win (test players included) against the same sums from our
 *    receipts, promotions left out on both sides.
 */
import './loadEnv.js'
import { pgaListAll, type PgaApiConfig } from '../src/casino/pgaApi.js'
import {
  hourBounds,
  hoursIn,
  reconcileHourly,
  reconcileRounds,
  reconcileTransactions,
  rupees,
  splitWindows,
  type GwReceipt,
  type GwRound,
  type HourTotals,
  type ReconcileFinding,
  type ReconcileWindow,
} from '../src/casino/pgaReconcile.js'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const MARGIN_BEFORE = 60 * MINUTE
const MARGIN_AFTER = 5 * MINUTE
/** §3.6: a report window is at most 31 days. */
const MAX_RANGE = 31 * 24 * HOUR
const PGA_PROVIDER_KEY = 'pgacasino'
const CHECKS = ['transactions', 'rounds', 'hourly'] as const
type Check = (typeof CHECKS)[number]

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

const JSON_OUT = hasFlag('json')
const log = (line = '') => { if (!JSON_OUT) console.log(line) }

function pgaConfig(): PgaApiConfig {
  const baseUrl = process.env.PGA_API_BASE_URL?.trim()
  const siteId = process.env.PGA_SITE_ID?.trim()
  const keyId = process.env.PGA_API_KEY?.trim()
  const secret = process.env.PGA_API_SECRET?.trim()
  if (!baseUrl || !siteId || !keyId || !secret) {
    throw new Error('PGA_API_BASE_URL, PGA_SITE_ID, PGA_API_KEY and PGA_API_SECRET must be set in shared/.env.')
  }
  return { baseUrl, siteId, keyId, secret }
}

function parseTime(name: string, value: string): Date {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) throw new Error(`--${name} is not a time: "${value}" (use ISO-8601, e.g. 2026-12-05T10:00:00Z)`)
  return d
}

function readRange(): ReconcileWindow {
  const fromArg = argValue('from')
  const toArg = argValue('to')
  const hoursArg = argValue('hours')
  if ((fromArg || toArg) && hoursArg) throw new Error('use either --from/--to or --hours, not both')
  let window: ReconcileWindow
  if (fromArg || toArg) {
    if (!fromArg || !toArg) throw new Error('--from and --to go together')
    window = { from: parseTime('from', fromArg), to: parseTime('to', toArg) }
  } else {
    const hours = hoursArg === undefined ? 1 : Number(hoursArg)
    if (!Number.isInteger(hours) || hours <= 0) throw new Error(`--hours must be a positive whole number (got "${hoursArg}")`)
    // §3.6: PGA recomputes an hour at T+10 min; pull it 15 minutes after it ends.
    const end = Math.floor((Date.now() - 15 * MINUTE) / HOUR) * HOUR
    window = { from: new Date(end - hours * HOUR), to: new Date(end) }
  }
  if (window.to.getTime() <= window.from.getTime()) throw new Error('--to must be after --from')
  if (window.to.getTime() - window.from.getTime() > MAX_RANGE) throw new Error('the range is longer than 31 days')
  if (window.to.getTime() > Date.now()) throw new Error('--to is in the future')
  return window
}

function readChecks(): Set<Check> {
  const skip = (argValue('skip') ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  for (const s of skip) if (!(CHECKS as readonly string[]).includes(s)) throw new Error(`--skip: unknown check "${s}" (one of ${CHECKS.join(', ')})`)
  return new Set(CHECKS.filter((c) => !skip.includes(c)))
}

const cents = (v: unknown): number | null => (v == null ? null : Math.round(Number(v) * 100))

async function main(): Promise<number> {
  const window = readRange()
  const checks = readChecks()
  const config = pgaConfig()
  const fetchFrom = new Date(window.from.getTime() - MARGIN_BEFORE)
  const fetchTo = new Date(Math.min(window.to.getTime() + MARGIN_AFTER, Date.now()))
  log(`PGA reconciliation, site ${config.siteId}`)
  log(`   range ${window.from.toISOString()} -> ${window.to.toISOString()} (PGA feeds fetched ${fetchFrom.toISOString()} -> ${fetchTo.toISOString()})`)

  const fetchFeed = async (path: string): Promise<Record<string, unknown>[]> => {
    const rows: Record<string, unknown>[] = []
    for (const w of splitWindows(fetchFrom, fetchTo)) rows.push(...(await pgaListAll(config, path, { from: w.from, to: w.to })))
    return rows
  }

  const { pool } = await import('../src/db/client.js')
  const findings: ReconcileFinding[] = []
  const summary: Record<string, unknown> = {}
  try {
    // Promotions are fetched for both the transactions check and the hourly one (they stay out of it).
    // §3.10 is newer than the rest of the API: a PGA site without it answers HTTP 404.
    let promoRows: Record<string, unknown>[] = []
    let promotionsAvailable = true
    if (checks.has('transactions') || checks.has('hourly')) {
      try {
        promoRows = await fetchFeed('promotions')
      } catch (err) {
        if (!(err instanceof Error && /failed: HTTP 404/.test(err.message))) throw err
        promotionsAvailable = false
        findings.push({ level: 'warning', check: 'promotions', key: 'promotions', message: 'PGA /promotions answered HTTP 404 (not on this PGA site yet): campaign money was not checked' })
        log('   promotions: not available on this PGA site (HTTP 404)')
      }
    }
    const promoTxIds = promoRows.map((r) => String(r.txId ?? '')).filter(Boolean)

    if (checks.has('transactions')) {
      const pgaRows = await fetchFeed('transactions')
      const wanted = new Set<string>()
      for (const r of [...pgaRows, ...promoRows]) {
        if (typeof r.txId === 'string') wanted.add(r.txId)
        if (typeof r.refTxId === 'string') wanted.add(r.refTxId)
      }
      const { rows } = await pool.query(
        `SELECT operation, tx_id, code, player_id, debit_amount, credit_amount, ref_tx_id, rolled_back_by, created_at
           FROM pga_transactions
          WHERE (site_id = $1 OR site_id IS NULL)
            AND ((created_at >= $2 AND created_at < $3) OR tx_id = ANY($4::varchar[]))`,
        [config.siteId, fetchFrom, fetchTo, [...wanted]]
      )
      const gw: GwReceipt[] = rows.map((r) => ({
        operation: r.operation, txId: r.tx_id, code: r.code, playerId: r.player_id,
        debitCents: cents(r.debit_amount), creditCents: cents(r.credit_amount),
        refTxId: r.ref_tx_id, rolledBackBy: r.rolled_back_by, createdAt: new Date(r.created_at),
      }))
      // A rollback's original may be older than the fetched range: load the ones still missing.
      const known = new Set(gw.map((r) => `${r.operation}:${r.txId}`))
      const originals = gw.filter((r) => r.operation === 'rollback' && r.refTxId && !known.has(`transaction:${r.refTxId}`)).map((r) => r.refTxId!)
      if (originals.length) {
        const more = await pool.query(
          `SELECT operation, tx_id, code, player_id, debit_amount, credit_amount, ref_tx_id, rolled_back_by, created_at
             FROM pga_transactions WHERE operation = 'transaction' AND tx_id = ANY($1::varchar[])`,
          [originals]
        )
        for (const r of more.rows) gw.push({
          operation: r.operation, txId: r.tx_id, code: r.code, playerId: r.player_id,
          debitCents: cents(r.debit_amount), creditCents: cents(r.credit_amount),
          refTxId: r.ref_tx_id, rolledBackBy: r.rolled_back_by, createdAt: new Date(r.created_at),
        })
      }
      const result = reconcileTransactions({ window, pgaRows, promoRows, gw, promotionsAvailable })
      findings.push(...result.findings)
      summary.transactions = { pgaRowsFetched: pgaRows.length, promotionRowsFetched: promoRows.length, pgaItemsInRange: result.pgaItems, gwReceiptsInRange: result.gwReceipts }
      log(`   transactions: ${result.pgaItems} PGA item(s) and ${result.gwReceipts} GW receipt(s) in range`)
    }

    if (checks.has('rounds')) {
      const pgaRounds = await fetchFeed('rounds')
      const roundIds = [...new Set(pgaRounds.map((r) => (typeof r.roundId === 'string' ? r.roundId : '')).filter(Boolean))]
      const { rows } = await pool.query(
        `SELECT b.user_id, b.game_round_id, b.status, b.metadata, b.created_at
           FROM casino_bets b JOIN casino_api_providers p ON p.id = b.provider_id
          WHERE p.key = $1 AND b.game_round_id IS NOT NULL
            AND ((b.created_at >= $2 AND b.created_at < $3) OR b.game_round_id = ANY($4::varchar[]))`,
        [PGA_PROVIDER_KEY, fetchFrom, fetchTo, roundIds]
      )
      const gwRounds: GwRound[] = rows.map((r) => {
        const meta = (r.metadata ?? {}) as Record<string, unknown>
        return {
          userId: Number(r.user_id), roundId: r.game_round_id, status: r.status,
          validBetCents: Number(meta.pgaValidBetCents ?? 0), validWinCents: Number(meta.pgaValidWinCents ?? 0),
          createdAt: new Date(r.created_at),
        }
      })
      const result = reconcileRounds({ window, pgaRounds, gwRounds })
      findings.push(...result.findings)
      summary.rounds = { pgaRoundsFetched: pgaRounds.length, pgaRoundsInRange: result.pgaRounds, gwRoundsInRange: result.gwRounds }
      log(`   rounds: ${result.pgaRounds} PGA round(s) and ${result.gwRounds} GW bet row(s) in range`)
    }

    if (checks.has('hourly')) {
      const bounds = hourBounds(window.from, window.to)
      const pgaRows = await pgaListAll(config, 'reports/hourly', { from: bounds.from.toISOString(), to: bounds.to.toISOString(), includeTest: true })
      const { rows } = await pool.query(
        `SELECT floor(extract(epoch FROM coalesce(transaction_time, created_at)) / 3600)::bigint * 3600 AS hour_epoch,
                coalesce(sum(round(coalesce(valid_bet, 0) * 100)), 0)::bigint AS bet_cents,
                coalesce(sum(round(coalesce(valid_win, 0) * 100)), 0)::bigint AS win_cents
           FROM pga_transactions
          WHERE operation = 'transaction' AND code = 'OK' AND rolled_back_by IS NULL
            AND (site_id = $1 OR site_id IS NULL)
            AND coalesce(transaction_time, created_at) >= $2 AND coalesce(transaction_time, created_at) < $3
            AND NOT (tx_id = ANY($4::varchar[]))
          GROUP BY 1`,
        [config.siteId, bounds.from, bounds.to, promoTxIds]
      )
      const gwHours = new Map<string, HourTotals>()
      for (const r of rows) gwHours.set(new Date(Number(r.hour_epoch) * 1000).toISOString(), { betCents: Number(r.bet_cents), winCents: Number(r.win_cents) })
      const result = reconcileHourly({ hours: hoursIn(bounds), pgaRows, gwHours })
      findings.push(...result.findings)
      summary.hourly = { hours: result.table.length, pgaRows: pgaRows.length, totals: result.totals }
      log(`   hourly: ${result.table.length} hour(s); valid bet / win PGA ${rupees(result.totals.pga.betCents)} / ${rupees(result.totals.pga.winCents)}, GW ${rupees(result.totals.gw.betCents)} / ${rupees(result.totals.gw.winCents)}`)
      if (!JSON_OUT && result.table.length <= 48) {
        for (const h of result.table) {
          if (h.pga.betCents || h.pga.winCents || h.gw.betCents || h.gw.winCents) {
            log(`     ${h.hour}  PGA ${rupees(h.pga.betCents)} / ${rupees(h.pga.winCents)}   GW ${rupees(h.gw.betCents)} / ${rupees(h.gw.winCents)}`)
          }
        }
      }
    }
  } finally {
    await pool.end()
  }

  const order = { error: 0, warning: 1, info: 2 } as const
  findings.sort((a, b) => order[a.level] - order[b.level])
  const count = (level: string) => findings.filter((f) => f.level === level).length
  const errors = count('error')
  if (JSON_OUT) {
    console.log(JSON.stringify({ siteId: config.siteId, from: window.from.toISOString(), to: window.to.toISOString(), summary, findings }, null, 2))
  } else {
    log()
    log(`Findings: ${errors} error(s), ${count('warning')} warning(s), ${count('info')} info`)
    const shown = findings.slice(0, 200)
    for (const f of shown) log(`   ${f.level.toUpperCase().padEnd(7)} ${f.check.padEnd(12)} ${f.key}  ${f.message}`)
    if (findings.length > shown.length) log(`   ... and ${findings.length - shown.length} more (use --json for all)`)
    if (!findings.length) log('   GW and PGA agree.')
  }
  return errors > 0 ? 1 : 0
}

// exitCode, not process.exit(): on Windows, exiting while fetch's keep-alive sockets close aborts Node.
main()
  .then((code) => { process.exitCode = code })
  .catch((err: unknown) => {
    console.error('\nPGA reconciliation failed:', err instanceof Error ? err.message : String(err))
    process.exitCode = 1
  })
