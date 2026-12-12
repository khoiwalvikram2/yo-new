/**
 * Wagering Wallet for Roll Over bonuses (owner approved 2026-12-12), on the player side:
 *  - bonusData (BonusItem, its campaignDetails) and bonusHistory (BonusHistoryItem) return wageringWallet: 'main' for a
 *    main-wallet card, 'bonus' for every other card (null in the database = 'bonus');
 *  - a main-wallet card's wageringAmount is its wagering_req (deposit x wagering), never recomputed from the bonus;
 *  - the main-wallet release (ledger meta.type bonus_main_wallet_release) is named in the player's statement, by the
 *    mapper and by the statement page's SQL alike;
 *  - a casino launch / bonus-wallet bet ties itself only to a bonus-wallet card: a main-wallet card has no money in
 *    the bonus wallet.
 *
 * No database: db is routed to a drizzle pg-proxy.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { afterEach, describe, mock, test } from 'node:test'
import { parse, type ObjectTypeDefinitionNode } from 'graphql'
import { userAppTypeDefs } from '@shared/types/domains/userApp/index.js'
import { has, sqlFake, type Statement } from '@shared/services/__tests__/sqlFake.js'
import { db } from '../db/client.js'
import { getActiveCasinoBonusAwardId, getBonusAwards, getBonusHistory, getTransactionTypeFromMeta } from './userAppRepo.js'

const USER = 4830
const TENANT = 'wagering-wallet-test'

const base = {
  campaign_id: 3, user_id: USER, domain: 'casino', type: 'deposit', amount: '100', currency: 'INR', trigger_amount: '1000',
  deposit_ref: 'dr:9', name: 'Deposit 10%', status: 'pending', awarded_at: '2026-12-12T06:00:00.000Z', activated_at: null,
  expiry_bonus_days: null, rules_json: {}, wagering: '2', current_wagering: '0', distribution_type: 'roll_over',
}
const cards = [
  { ...base, id: 71, wagering_wallet: 'main', wagering_req: '2000' },
  { ...base, id: 72, wagering_wallet: null, wagering_req: '200' },
  { ...base, id: 73, wagering_wallet: 'bonus', wagering_req: '200' },
]

function routeDb(rows: Record<string, unknown>[] = cards) {
  const fake = sqlFake([
    { match: has('from "bonus_awards"'), rows },
    { match: has('from "deposit_requests"'), rows: [{ id: 1 }] },
  ])
  mock.method(db as any, 'select', fake.db.select)
  for (const name of ['insert', 'update', 'delete', 'execute', 'transaction']) {
    mock.method(db as any, name, () => {
      throw new Error(`db.${name} must not be reached`)
    })
  }
  return fake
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

describe('the wagering wallet on the player API', () => {
  test('BonusItem, BonusHistoryItem and BonusCampaignDetails expose wageringWallet: String', () => {
    assert.equal(fieldType('BonusItem', 'wageringWallet'), 'String')
    assert.equal(fieldType('BonusHistoryItem', 'wageringWallet'), 'String')
    assert.equal(fieldType('BonusCampaignDetails', 'wageringWallet'), 'String')
  })

  test('bonusData: main for a main-wallet card, bonus otherwise; a main card\'s wagering is its deposit x wagering', async () => {
    routeDb()
    const rows = (await getBonusAwards(USER, TENANT)) as any[]
    assert.deepEqual(rows.map((r) => [r.id, r.wageringWallet, r.wageringAmount]), [['71', 'main', 2000], ['72', 'bonus', 200], ['73', 'bonus', 200]])
    assert.deepEqual(rows.map((r) => r.campaignDetails?.wageringWallet), ['main', 'bonus', 'bonus'])
  })

  test('bonusHistory returns it too', async () => {
    routeDb()
    const rows = (await getBonusHistory(USER, TENANT)) as any[]
    assert.deepEqual(rows.map((r) => [r.id, r.wageringWallet, r.wageringAmount]), [['71', 'main', 2000], ['72', 'bonus', 200], ['73', 'bonus', 200]])
  })
})

describe('the main-wallet release in the player\'s statement', () => {
  test('the mapper names it', () => {
    assert.equal(getTransactionTypeFromMeta('bonus_main_wallet_release', 'credit', 100), 'Bonus Release to Cash')
  })

  test('the statement page\'s SQL names it the same way, for meta.type and for the ledger row type', () => {
    const source = fs.readFileSync(new URL('./statementPageRepo.ts', import.meta.url), 'utf8')
    const lists = source.match(/IN \('deposit','withdrawal'[^)]*\)/g) ?? []
    assert.equal(lists.length, 2)
    for (const list of lists) assert.match(list, /'bonus_main_wallet_release'/)
    assert.equal(source.match(/WHEN 'bonus_main_wallet_release' THEN 'Bonus Release to Cash'/g)?.length, 2)
  })
})

describe('the card a bonus-wallet casino bet belongs to', () => {
  test('is looked up among bonus-wallet cards only', async () => {
    const fake = routeDb([{ id: 72 }])
    assert.equal(await getActiveCasinoBonusAwardId(USER, TENANT), 72)
    const read = fake.statements.find((s: Statement) => s.flat.includes('from "bonus_awards"'))!
    assert.match(read.flat, /"wagering_wallet" is null or "bonus_awards"\."wagering_wallet" = \$/)
    assert.ok(read.params.includes('bonus'))
  })
})
