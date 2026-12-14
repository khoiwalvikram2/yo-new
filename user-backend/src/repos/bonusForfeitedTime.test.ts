/**
 * The player's Bonus page shows when a forfeited (cancelled) card was forfeited (owner 2026-12-14). bonusData's
 * completedAt carries that time: every cancel path stamps completed_at, and a card an admin cancelled before the
 * admin path stamped it falls back to admin_status_updated_at. Only a cancelled card falls back.
 *
 * No database: db is routed to a drizzle pg-proxy.
 */
import assert from 'node:assert/strict'
import { afterEach, test, mock } from 'node:test'
import { has, sqlFake } from '@shared/services/__tests__/sqlFake.js'
import { db } from '../db/client.js'
import { getBonusAwards } from './userAppRepo.js'

const USER = 4813
const TENANT = 'bonus-forfeited-time-test'
const AWARDED = '2026-12-01T20:30:00.000Z'
const ADMIN_TIME = '2026-12-03T09:15:00.000Z'
const DONE_TIME = '2026-12-04T11:45:00.000Z'

const base = { campaign_id: 3, user_id: USER, domain: 'casino', type: 'deposit', amount: '50', currency: 'INR', trigger_amount: '500', deposit_ref: null, name: 'Deposit 10%', awarded_at: AWARDED, expiry_bonus_days: 3, rules_json: {} }
const cards = [
  { ...base, id: 71, status: 'cancelled', completed_at: DONE_TIME, admin_status_updated_at: ADMIN_TIME },
  { ...base, id: 72, status: 'cancelled', completed_at: null, admin_status_updated_at: ADMIN_TIME },
  { ...base, id: 73, status: 'cancelled', completed_at: null, admin_status_updated_at: null },
  { ...base, id: 74, status: 'active', completed_at: null, admin_status_updated_at: ADMIN_TIME },
]

function routeDb() {
  const fake = sqlFake([
    { match: has('from "bonus_awards"'), rows: cards },
    { match: has('from "deposit_requests"'), rows: [{ id: 1 }] },
  ])
  mock.method(db as any, 'select', fake.db.select)
  for (const name of ['insert', 'update', 'delete', 'execute', 'transaction']) {
    mock.method(db as any, name, () => {
      throw new Error(`db.${name} must not be reached`)
    })
  }
}

afterEach(() => mock.restoreAll())

test('a cancelled card\'s completedAt is its forfeit time; an old admin cancel falls back to the admin update time', async () => {
  routeDb()
  const rows = await getBonusAwards(USER, TENANT)
  assert.deepEqual(rows.map((r: any) => [r.id, r.completedAt]), [
    ['71', DONE_TIME],
    ['72', ADMIN_TIME],
    ['73', null],
    ['74', null],
  ])
})
