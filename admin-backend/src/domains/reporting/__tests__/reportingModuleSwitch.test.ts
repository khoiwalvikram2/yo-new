/**
 * The `reporting { … }` namespace while a whitelabel has modules switched off (owner, 2026-12-10). Every field of
 * ReportingQuery is an agent's subtree report (agentId: ID!), so it belongs to the agents module; and a product that
 * is off is not reported. The namespace itself checks only reporting.pnl:view, and its fields decide by identity,
 * so the permission marker alone does not reach them.
 *
 * No database: every `db` method throws a known error, so "got past the gate" shows as that error or an empty list.
 */
import { after, before, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { db, pool } from '@src/db/client.js'
import { reportingResolvers } from '../resolvers/index.js'

const METHODS = ['select', 'insert', 'update', 'delete', 'execute', 'transaction'] as const
const originals: Record<string, unknown> = {}
let touched = 0

before(() => {
  for (const m of METHODS) originals[m] = (db as any)[m]
})
beforeEach(() => {
  touched = 0
  for (const m of METHODS) {
    ;(db as any)[m] = () => {
      touched++
      throw new Error('real database access is not allowed in this test')
    }
  }
})
after(async () => {
  for (const [m, f] of Object.entries(originals)) (db as any)[m] = f
  await pool.end().catch(() => {})
})

const staff = (off: string[]) => ({
  user: { sub: '9', type: 'admin', roles: ['Whitelabel Admin'] },
  tenant: 'wl',
  permissions: [{ domain: 'reporting.pnl', actions: ['view'] }],
  modulesOff: off,
})
const args = { agentId: 'a1', periodFrom: '2026-12-01', periodTo: '2026-12-10' }
const FIELDS = ['ggrTrends', 'domainBreakdown', 'playerActivity', 'topPlayers', 'topEvents'] as const

describe('ReportingQuery while agents are off', () => {
  for (const field of FIELDS) {
    test(`${field} is refused`, async () => {
      const run = (reportingResolvers.ReportingQuery as any)[field]
      await assert.rejects(async () => run({}, args, staff(['agents']), null), /Agents are switched off/)
      assert.equal(touched, 0, `${field} read the database while agents are off`)
    })
  }
})

describe('topEvents for a product that is off', () => {
  test('answers nothing without reading', async () => {
    const run = (reportingResolvers.ReportingQuery as any).topEvents
    const rows = await run({}, { ...args, domain: 'sports' }, staff(['sports']), null)
    assert.deepEqual(rows, [])
    assert.equal(touched, 0, 'topEvents read the database for an off product')
  })
})
