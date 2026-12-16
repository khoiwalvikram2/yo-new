/**
 * A player's bets while the whitelabel has a product switched off (owner, 2026-12-10: an off product is not shown,
 * old data included). playerBets is gated on players.bets:view only, so the product switch must be read inside it.
 *
 * No database: the shared `db` handle is pointed at a drizzle pg-proxy that answers every statement with no rows
 * and records the SQL, so the test can see which bet tables were read.
 */
import { after, before, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { drizzle } from 'drizzle-orm/pg-proxy'
import { db, pool } from '@src/db/client.js'
import { withModulesOff } from '@shared/access/adminModules.js'
import { playersQueryResolvers } from '../queries.js'

const METHODS = ['select', 'insert', 'update', 'delete', 'execute', 'transaction'] as const
const originals: Record<string, unknown> = {}
let statements: string[] = []

before(() => {
  for (const m of METHODS) originals[m] = (db as any)[m]
})
beforeEach(() => {
  statements = []
  const fake = drizzle(async (sqlText: string) => {
    statements.push(sqlText.replace(/\s+/g, ' ').toLowerCase())
    return { rows: [] }
  }) as any
  for (const m of ['select', 'insert', 'update', 'delete', 'execute'] as const) (db as any)[m] = fake[m].bind(fake)
  ;(db as any).transaction = async (fn: (tx: any) => Promise<unknown>) => fn(fake)
})
after(async () => {
  for (const [m, f] of Object.entries(originals)) (db as any)[m] = f
  await pool.end().catch(() => {})
})

function staff(off: string[]) {
  return {
    user: { sub: '9', type: 'admin', roles: ['Whitelabel Admin'] },
    tenant: 'wl',
    permissions: withModulesOff([{ domain: 'players', actions: ['view'] }, { domain: 'players.bets', actions: ['view'] }], off as any),
    modulesOff: off,
  }
}

async function tablesRead(product: string, off: string[]): Promise<string[]> {
  try {
    await (playersQueryResolvers as any).playerBets(null, { playerId: '7', filter: { product } }, staff(off))
  } catch {
    // An empty answer may not shape into a page; only the statements matter here.
  }
  return ['sports_bets', 'casino_bets', 'matka_bets'].filter((t) => statements.some((s) => s.includes(`"${t}"`)))
}

describe('playerBets while a product is off', () => {
  test('all products: the off product is not read', async () => {
    const read = await tablesRead('all', ['casino'])
    assert.equal(read.includes('casino_bets'), false, `casino_bets was read while casino is off (read: ${read.join(', ')})`)
    assert.equal(read.includes('sports_bets'), true, `sports_bets was not read (read: ${read.join(', ')})`)
  })

  test('asking for the off product reads nothing of it', async () => {
    const read = await tablesRead('casino', ['casino'])
    assert.deepEqual(read, [], `bet tables read for an off product: ${read.join(', ')}`)
  })

  test('with nothing off, every product is read', async () => {
    const read = await tablesRead('all', [])
    assert.deepEqual(read, ['sports_bets', 'casino_bets', 'matka_bets'])
  })
})
