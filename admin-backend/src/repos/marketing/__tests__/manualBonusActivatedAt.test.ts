/**
 * The player's bonus page shows which card the player activated (bonus_awards.activated_at, migration 0025). A
 * manual grant from the admin panel (grantBonus → createManualBonusAward) inserts its card already active, crediting
 * the bonus wallet at once, so the card is activated when it is made: the insert stamps activated_at.
 *
 * No database: db.select and db.insert are routed to a drizzle pg-proxy that records every statement.
 */
import assert from 'node:assert/strict'
import { afterEach, mock, test } from 'node:test'
import { has, insertedValues, sqlFake } from '@shared/services/__tests__/sqlFake.js'
import { db } from '@src/db/client.js'
import { createManualBonusAward } from '../bonusesRepo.js'

afterEach(() => mock.restoreAll())

test('a manual grant\'s card is inserted active with activated_at stamped now', async () => {
  const fake = sqlFake([
    { match: has('from "bonus_campaigns"'), rows: [{ id: 5, tenant: 'manual-grant-test', name: 'Manual / Admin grants', domain: 'global', type: 'direct_amount', status: 'draft', currency: 'INR' }] },
    { match: has('insert into "bonus_awards"'), rows: [{ id: 77, campaign_id: 5, user_id: 4813, status: 'active' }] },
  ])
  mock.method(db as any, 'select', fake.db.select)
  mock.method(db as any, 'insert', fake.db.insert)

  const row = await createManualBonusAward('manual-grant-test', 4813, { amount: 500, currency: 'INR', bonusType: 'manual', wageringRequirement: 0 })
  assert.equal(row.id, 77)

  const insert = fake.statements.find((s) => s.flat.startsWith('insert into "bonus_awards"'))
  assert.ok(insert)
  const values = insertedValues(insert)
  assert.equal(values.status, 'active')
  assert.ok(values.activated_at, `activated_at is stamped: ${insert.flat}`)
  assert.ok(Math.abs(Date.now() - new Date(String(values.activated_at)).getTime()) < 60_000, 'activated_at is now')
})
