/**
 * A player's Transactions while the whitelabel has agents switched off (owner, 2026-12-10: old data of an off module
 * is hidden). Chips belong to the agents module: a CREDIT player's upline moves them (Deposit / Withdraw chips), and
 * each move is a CHIP_DEPOSIT / CHIP_WITHDRAW row on the player's statement. With agents off those rows are left
 * out, as the agents' credit adjustments already are (players.credit is an agents domain); with agents on they stay.
 *
 * No database: the statement's one query is caught and read, never run.
 */
import { after, before, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { PgDialect } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'
import { db, pool } from '@src/db/client.js'
import { withModulesOff, type AdminModule } from '@shared/access/adminModules.js'
import { playersQueryResolvers } from '../resolvers/queries.js'

const NO_DB = 'real database access is not allowed in this test'
const METHODS = ['select', 'insert', 'update', 'delete', 'transaction', 'query'] as const
const originals: Record<string, unknown> = {}
let sent: SQL[] = []

before(() => {
  for (const m of [...METHODS, 'execute']) originals[m] = (db as any)[m]
})
beforeEach(() => {
  sent = []
  for (const m of METHODS) {
    ;(db as any)[m] =
      m === 'query'
        ? new Proxy({}, { get: () => new Proxy({}, { get: () => async () => { throw new Error(NO_DB) } }) })
        : () => {
            throw new Error(NO_DB)
          }
  }
  ;(db as any).execute = async (query: SQL) => {
    sent.push(query)
    return { rows: [{ total: 0, items: [] }] }
  }
})
after(async () => {
  for (const [m, f] of Object.entries(originals)) (db as any)[m] = f
  await pool.end().catch(() => {})
})

const wlAdmin = (off: AdminModule[]) => ({
  tenant: 'wl-chips-off',
  whitelabel: { id: 'wl-chips-off' },
  user: { sub: '9', type: 'admin', roles: ['Whitelabel Admin'] },
  permissions: withModulesOff(
    [
      { domain: 'players.transactions', actions: ['view'] },
      { domain: 'players.credit', actions: ['view'] },
    ],
    off
  ),
  modulesOff: off,
})

/** The value the statement query was given for "include chip rows", or a failure when no such switch exists. */
async function chipRowsIncluded(off: AdminModule[]): Promise<unknown> {
  await (playersQueryResolvers as any).playerTransactions(null, { playerId: '42', filter: {} }, wlAdmin(off))
  assert.equal(sent.length, 1, 'the statement was not read with one query')
  const { sql: text, params } = new PgDialect().sqlToQuery(sent[0])
  const gate = text.match(/\(\$(\d+)::boolean AND l\.type IN \('CHIP_DEPOSIT','CHIP_WITHDRAW'\)\)/)
  assert.ok(gate, 'chip rows are listed whatever the agents switch says')
  return params[Number(gate[1]) - 1]
}

describe("a player's Transactions and the agents switch", () => {
  it('leaves chip rows out while agents are off', async () => {
    assert.equal(await chipRowsIncluded(['agents']), false)
  })

  it('lists chip rows while agents are on', async () => {
    assert.equal(await chipRowsIncluded([]), true)
  })

  it('lists chip rows while only another module is off', async () => {
    assert.equal(await chipRowsIncluded(['casino', 'bonuses']), true)
  })
})
