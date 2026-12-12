/**
 * Wagering Wallet for Roll Over bonuses (owner approved 2026-12-12): the admin GraphQL contract the admin form codes
 * against. `enum WageringWallet { bonus main }`, read on BonusCampaign and BonusAwardAdminRow, written through
 * BonusCampaignCreateInput and BonusCampaignUpdateInput. No database.
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/domains/marketing/__tests__/bonusWageringWalletSchema.test.ts
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { buildSchema, GraphQLEnumType, type GraphQLInputObjectType, type GraphQLObjectType } from 'graphql'
import { typeDefs } from '@src/types/graphql.js'

const schema = buildSchema(typeDefs)

describe('Wagering Wallet in the admin schema', () => {
  it('is an enum of bonus and main', () => {
    const type = schema.getType('WageringWallet')
    assert.ok(type instanceof GraphQLEnumType, 'enum WageringWallet is defined')
    assert.deepEqual(type.getValues().map((v) => v.name), ['bonus', 'main'])
  })

  for (const name of ['BonusCampaign', 'BonusAwardAdminRow']) {
    it(`is read on ${name}`, () => {
      const field = (schema.getType(name) as GraphQLObjectType).getFields().wageringWallet
      assert.ok(field, `${name}.wageringWallet exists`)
      assert.equal(String(field.type), 'WageringWallet')
    })
  }

  for (const name of ['BonusCampaignCreateInput', 'BonusCampaignUpdateInput']) {
    it(`is written through ${name}, optional`, () => {
      const field = (schema.getType(name) as GraphQLInputObjectType).getFields().wageringWallet
      assert.ok(field, `${name}.wageringWallet exists`)
      assert.equal(String(field.type), 'WageringWallet')
    })
  }
})
