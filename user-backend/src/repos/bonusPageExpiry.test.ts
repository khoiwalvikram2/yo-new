/**
 * The player's bonus page (redesign, 2026-12-12):
 *  - shows which card of a deposit the player activated: bonusData and bonusHistory return activatedAt (ISO, null for
 *    a card never activated), from bonus_awards.activated_at (migration 0025);
 *  - shows each card's expiry date, and that date is the one the card really expires on (bonusExpiry.ts):
 *    awardedAt + campaign.expiryBonusDays in IST days. A campaign with no expiryBonusDays never expires, so a card
 *    of one shows no expiry date (rulesJson.expiryDays, which nothing writes, no longer counts);
 *  - expires the player's overdue cards lazily before listing them, and that never makes the page fail;
 *  - names the expiry's ledger debit 'Bonus Expired' in the player's statement, not the sign-based 'Withdrawal'.
 *
 * No database: db is routed to a drizzle pg-proxy. Against real Postgres: bonusExpiry.integration.test.ts.
 */
import assert from 'node:assert/strict'
import { afterEach, describe, mock, test } from 'node:test'
import { parse, type ObjectTypeDefinitionNode } from 'graphql'
import { userAppTypeDefs } from '@shared/types/domains/userApp/index.js'
import { has, sqlFake } from '@shared/services/__tests__/sqlFake.js'
import { db } from '../db/client.js'
import { expireOverdueBonusesForPlayer, getBonusAwards, getBonusHistory, getTransactionTypeFromMeta } from './userAppRepo.js'

const USER = 4812
const TENANT = 'bonus-page-expiry-test'

const base = { campaign_id: 3, user_id: USER, domain: 'casino', type: 'deposit', amount: '50', currency: 'INR', trigger_amount: '500', deposit_ref: 'dr:9', name: 'Deposit 10%' }
const cards = [
  { ...base, id: 61, status: 'active', awarded_at: '2026-12-01T20:30:00.000Z', activated_at: '2026-12-02T08:00:00.000Z', expiry_bonus_days: 3, rules_json: {} },
  { ...base, id: 62, status: 'cancelled', awarded_at: '2026-12-01T20:30:00.000Z', activated_at: null, expiry_bonus_days: null, rules_json: { expiryDays: 5 } },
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

function fieldType(typeName: string, field: string): string | undefined {
  const doc = parse(userAppTypeDefs)
  const type = doc.definitions.find(
    (d): d is ObjectTypeDefinitionNode => d.kind === 'ObjectTypeDefinition' && d.name.value === typeName,
  )
  const f = type?.fields?.find((x) => x.name.value === field)
  return f?.type.kind === 'NamedType' ? f.type.name.value : f ? f.type.kind : undefined
}

describe('which card the player activated', () => {
  test('BonusItem and BonusHistoryItem expose activatedAt: String (nullable)', () => {
    assert.equal(fieldType('BonusItem', 'activatedAt'), 'String')
    assert.equal(fieldType('BonusHistoryItem', 'activatedAt'), 'String')
  })

  test('bonusData returns activatedAt as ISO, null for a card never activated', async () => {
    routeDb()
    const rows = await getBonusAwards(USER, TENANT)
    assert.deepEqual(rows.map((r: any) => [r.id, r.activatedAt]), [['61', '2026-12-02T08:00:00.000Z'], ['62', null]])
  })

  test('bonusHistory returns it too', async () => {
    routeDb()
    const rows = await getBonusHistory(USER, TENANT)
    assert.deepEqual(rows.map((r: any) => [r.id, r.activatedAt]), [['61', '2026-12-02T08:00:00.000Z'], ['62', null]])
  })
})

describe('the expiry date a card shows is the date it expires on', () => {
  test('awardedAt + the campaign\'s expiry days; no date for a campaign without expiry days', async () => {
    routeDb()
    const listed = await getBonusAwards(USER, TENANT)
    assert.deepEqual(listed.map((r: any) => [r.id, r.expiresAt]), [['61', '2026-12-04T20:30:00.000Z'], ['62', null]])
    routeDb()
    const history = await getBonusHistory(USER, TENANT)
    assert.deepEqual(history.map((r: any) => [r.id, r.expiresAt ?? null]), [['61', '2026-12-04T20:30:00.000Z'], ['62', null]])
  })
})

describe('the lazy expiry before the page lists the cards', () => {
  test('a failing expiry is logged and never fails the page', async () => {
    mock.method(db as any, 'select', () => {
      throw new Error('connection refused')
    })
    mock.method(db as any, 'update', () => {
      throw new Error('connection refused')
    })
    const logged: unknown[][] = []
    mock.method(console, 'error', (...args: unknown[]) => {
      logged.push(args)
    })
    await assert.doesNotReject(expireOverdueBonusesForPlayer(USER, TENANT))
    assert.ok(logged.some((a) => String(a[0]).includes('bonus')), 'the failure is logged')
  })
})

describe('the player\'s statement', () => {
  test('names the expiry\'s bonus debit Bonus Expired', () => {
    assert.equal(getTransactionTypeFromMeta('bonus_expired', 'debit', -250), 'Bonus Expired')
  })
})
