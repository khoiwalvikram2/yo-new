/**
 * The player site lists a player's deposits first, then each deposit's bonus cards, and lets the player keep one
 * card per deposit (owner, 2026-12-12). It needs to know which deposit each card belongs to: bonusData (and
 * bonusHistory) return the card's deposit_ref as depositRef, null for a card no deposit created.
 *
 * No database: db.select is routed to a drizzle pg-proxy that answers the card and deposit reads.
 */
import assert from 'node:assert/strict'
import { afterEach, describe, mock, test } from 'node:test'
import { parse, type ObjectTypeDefinitionNode } from 'graphql'
import { userAppTypeDefs } from '@shared/types/domains/userApp/index.js'
import { has, sqlFake } from '@shared/services/__tests__/sqlFake.js'
import { db } from '../db/client.js'
import { getBonusAwards, getBonusHistory } from './userAppRepo.js'

const USER = 4804
const TENANT = 'deposit-ref-test'

const cards = [
  { id: 21, campaign_id: 3, user_id: USER, domain: 'casino', type: 'deposit', amount: '50', currency: 'INR', status: 'pending', awarded_at: '2026-12-12T06:00:00Z', trigger_amount: '500', deposit_ref: 'dr:77', name: 'Deposit 10%' },
  { id: 22, campaign_id: 4, user_id: USER, domain: 'casino', type: 'signup', amount: '25', currency: 'INR', status: 'pending', awarded_at: '2026-12-11T06:00:00Z', trigger_amount: null, deposit_ref: null, name: 'Welcome' },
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

describe('which deposit a card belongs to', () => {
  test('BonusItem and BonusHistoryItem expose depositRef: String (nullable)', () => {
    assert.equal(fieldType('BonusItem', 'depositRef'), 'String')
    assert.equal(fieldType('BonusHistoryItem', 'depositRef'), 'String')
  })

  test('bonusData returns each card\'s deposit ref, null for a card no deposit created', async () => {
    routeDb()
    const rows = await getBonusAwards(USER, TENANT)
    assert.deepEqual(rows.map((r: any) => [r.id, r.depositRef]), [['21', 'dr:77'], ['22', null]])
  })

  test('bonusHistory returns it too', async () => {
    routeDb()
    const rows = await getBonusHistory(USER, TENANT)
    assert.deepEqual(rows.map((r: any) => [r.id, r.depositRef]), [['21', 'dr:77'], ['22', null]])
  })
})
