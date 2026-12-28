/**
 * One category per game type on a whitelabel's Live Casino tab (owner 2026-12-28): "Live Roulette" folds into
 * "Roulette" (and Blackjack, Baccarat, Poker, More Games the same way), the other live categories lose "Live"
 * (Teen Patti, Andar Bahar, Dragon Tiger, Game Shows, Sic Bo), and an empty second "Casino lounge" goes.
 *
 *   npm run casino:merge-live-categories -- --tenant default            # dry run: shows the change, saves nothing
 *   npm run casino:merge-live-categories -- --tenant default --apply    # writes a backup JSON, then saves
 *
 * Options: --backup-dir DIR (default: the home folder). Runs in one transaction; a dry run rolls it back.
 */
import 'dotenv/config'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import pg from 'pg'
import { formatLiveCategoryMergeReport } from '../src/casino/liveCategoryMerge.js'
import { mergeLiveCasinoCategoriesForTenant } from '../src/casino/liveCategoryMergeDb.js'

function parseArgs(argv: string[]) {
  const out = { tenant: '', apply: false, backupDir: os.homedir() }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--apply') out.apply = true
    else if (arg === '--tenant') out.tenant = argv[++i] ?? ''
    else if (arg === '--backup-dir') out.backupDir = argv[++i] ?? ''
    else throw new Error(`unknown option ${arg}`)
  }
  if (!out.tenant) throw new Error('--tenant is required (the whitelabel id, e.g. default)')
  if (!out.backupDir) throw new Error('--backup-dir needs a folder')
  return out
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set')
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL })
  await client.connect()
  try {
    const database = (await client.query('SELECT current_database() AS name')).rows[0].name
    const tenant = (await client.query('SELECT id, name, domain FROM whitelabels WHERE id = $1', [args.tenant])).rows[0]
    if (!tenant) throw new Error(`no whitelabel with id ${args.tenant}`)
    console.log(`Database: ${database}`)
    console.log(`Whitelabel: ${tenant.id} (${tenant.name}, ${tenant.domain})`)
    console.log(args.apply ? 'Mode: APPLY' : 'Mode: DRY RUN (nothing is saved)')

    await client.query('BEGIN')
    let backupFile = ''
    if (args.apply) {
      // Every Live Casino tab category and its game links, as they are before the change.
      await client.query('SELECT id FROM casino_categories WHERE tenant_id = $1 FOR UPDATE', [args.tenant])
      const categories = (await client.query(`SELECT * FROM casino_categories WHERE tenant_id = $1 AND main_category IN ('live_casino', 'casino') ORDER BY id`, [args.tenant])).rows
      const links = (await client.query('SELECT * FROM casino_category_games WHERE category_id = ANY($1::int[]) ORDER BY category_id, "order", id', [categories.map((c) => c.id)])).rows
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      backupFile = path.join(args.backupDir, `casino-categories-${args.tenant}-${stamp}.json`)
      fs.writeFileSync(backupFile, JSON.stringify({ database, tenant, takenAt: new Date().toISOString(), categories, links }, null, 1))
    }

    const result = await mergeLiveCasinoCategoriesForTenant(client, args.tenant)
    for (const text of formatLiveCategoryMergeReport(result)) console.log(text)

    if (args.apply) {
      await client.query('COMMIT')
      console.log(`\nSAVED. Backup of the old categories: ${backupFile}`)
    } else {
      await client.query('ROLLBACK')
      console.log('\nDRY RUN: rolled back, nothing saved. Run again with --apply to save.')
    }
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    await client.end()
  }
}

main().catch((error) => {
  console.error('FAILED:', error instanceof Error ? error.message : error)
  process.exit(1)
})
