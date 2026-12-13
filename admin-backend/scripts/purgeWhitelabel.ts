/**
 * Permanently deletes a whitelabel and every row that belongs to it: its players, staff, agents, wallets, ledgers,
 * chip statements, bets, bonuses, VIP data, matka markets, CRM data, settings, roles, its own audit rows and the
 * whitelabel row. Shared catalogues (sports, casino games/vendors/providers) and other whitelabels are not touched.
 * Logic and the list of dependent tables: src/domains/common/whitelabelPurgePlan.ts.
 *
 * Which rows belong to the whitelabel is read from the database itself: every table with a tenant / tenant_id /
 * whitelabel_id column, plus the tables in WHITELABEL_DEPENDENTS that hang off those rows without a tenant column.
 * The delete order comes from the foreign keys.
 *
 * Usage (from admin-backend). DRY RUN: deletes inside a transaction, prints the counts and checks, then ROLLBACK:
 *   npm run purge:whitelabel -- --tenant apnacasino-com
 * Apply: the same run again as a rehearsal (rolled back), then asks you to type the whitelabel id, then deletes and
 * commits in a fresh transaction:
 *   npm run purge:whitelabel -- --tenant apnacasino-com --apply
 *
 * Safety:
 *   - Refuses an empty id, the `default` tenant and ids that are not in `whitelabels`.
 *   - One REPEATABLE READ transaction. It rolls back if, after deleting, any of the whitelabel's rows remain, or if
 *     the number of rows of anyone else changed in any public table (e.g. through a cascade).
 *   - audit_logs: only rows whose own tenant column is the whitelabel; never by resource_id.
 *   - Kept: other tenants' rows that name the whitelabel (platform credit history, audit rows about it).
 *   - Irreversible on --apply. Take a pg_dump backup first, then restart both backends.
 */

import 'dotenv/config'
import pg from 'pg'
import readline from 'node:readline/promises'
import { assertPurgeableTenant, runWhitelabelPurge, type PurgeReport } from '../src/domains/common/whitelabelPurgePlan.js'

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}

/** One attempt in its own REPEATABLE READ transaction; commits only when asked and every check passed. */
async function attempt(client: pg.Client, tenant: string, commit: boolean): Promise<PurgeReport & { committed: boolean }> {
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ')
  try {
    const report = await runWhitelabelPurge((text, params) => client.query(text, params as any[]), tenant)
    if (commit && report.problems.length === 0) {
      const r = await client.query('COMMIT')
      // An aborted transaction answers COMMIT with ROLLBACK: never report that as deleted.
      if (r.command !== 'COMMIT') throw new Error(`COMMIT answered ${r.command}: nothing deleted`)
      return { ...report, committed: true }
    }
    await client.query('ROLLBACK')
    return { ...report, committed: false }
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  }
}

function print(report: PurgeReport, title: string) {
  const w = report.whitelabel
  console.log(`\n=== ${title} ===`)
  console.log(`Database   : ${report.database}`)
  console.log(`Whitelabel : ${w.id}  (${w.name ?? '-'}, ${w.domain ?? '-'})`)
  console.log(`Rows of ${report.tenant}, in delete order:`)
  for (const s of report.steps) {
    if (!s.rows && !s.deleted) continue
    const cascade = s.rows > s.deleted ? `  (${s.rows - s.deleted} by cascade)` : ''
    console.log(`  ${s.table.padEnd(46)} ${String(s.rows).padStart(8)}${cascade}`)
  }
  console.log(`  ${'(total)'.padEnd(46)} ${String(report.totalRows).padStart(8)}`)
  console.log(`Plan       : ${report.steps.length} tables; all ${report.tablesChecked} public tables counted before and after`)
  if (report.selectionCleared) console.log(`Cleared    : ${report.selectionCleared} admin users of other whitelabels had ${report.tenant} selected in the panel`)
  console.log(report.auditLogs)
  for (const k of report.kept) console.log(`Kept       : ${k}`)
  for (const d of report.skippedDependents) console.log(`Skipped    : ${d} (not in this database)`)
  if (report.problems.length) {
    console.error('\nChecks failed, ROLLBACK (nothing changed):')
    for (const p of report.problems) console.error('  - ' + p)
  } else {
    console.log(`Checks     : nothing of ${report.tenant} left; rows of everyone else unchanged in every table`)
  }
}

async function main(): Promise<number> {
  let tenant: string
  try {
    tenant = assertPurgeableTenant(arg('tenant') ?? '')
  } catch (err) {
    console.error((err as Error).message)
    console.error('Usage: npm run purge:whitelabel -- --tenant <whitelabel-id> [--apply]')
    return 2
  }
  const apply = process.argv.includes('--apply')
  if (!process.env.DATABASE_URL) { console.error('DATABASE_URL not set'); return 2 }

  const client = new pg.Client({ connectionString: process.env.DATABASE_URL })
  await client.connect()
  try {
    const rehearsal = await attempt(client, tenant, false)
    print(rehearsal, apply ? 'REHEARSAL (rolled back)' : 'DRY RUN (rolled back, nothing changed)')
    if (rehearsal.problems.length) return 1
    if (!apply) {
      console.log('\nDry run: ROLLBACK, nothing changed. Re-run with --apply to delete.')
      return 0
    }

    const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
    const typed = (await rl.question(`\n*** APPLY: this deletes whitelabel ${tenant} in ${rehearsal.database} permanently. Type the whitelabel id to confirm: `)).trim()
    rl.close()
    if (typed !== tenant) { console.error('Did not match. Nothing done.'); return 1 }

    const real = await attempt(client, tenant, true)
    print(real, real.committed ? 'APPLIED' : 'NOT APPLIED (rolled back)')
    if (!real.committed) return 1
    console.log(`\nCOMMITTED. Whitelabel ${tenant} and all its data are deleted. Restart both backends now.`)
    return 0
  } catch (err) {
    console.error('\nError, ROLLBACK (nothing changed):', (err as Error).message)
    return 1
  } finally {
    await client.end()
  }
}

process.exit(await main())
