/**
 * Query.casinoProviders takes the lobby the drawer sits on, as casinoCategories does (owner 2026-12-19: a provider
 * with no game on the page is not offered). The repo half is casinoProvidersLobby.integration.test.ts.
 *   node --test --import tsx src/domains/userApp/casinoProvidersArgs.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildSchema, type GraphQLObjectType } from 'graphql'
import { typeDefs } from '../../types/graphql.js'

test('casinoProviders takes liveOnly, slotsOnly and includeCasinoTab, all optional', () => {
  const field = (buildSchema(typeDefs).getQueryType() as GraphQLObjectType).getFields().casinoProviders
  assert.ok(field, 'Query.casinoProviders exists')
  const args = Object.fromEntries(field.args.map((arg) => [arg.name, String(arg.type)]))
  assert.equal(args.liveOnly, 'Boolean')
  assert.equal(args.slotsOnly, 'Boolean')
  assert.equal(args.includeCasinoTab, 'Boolean')
  assert.equal(args.category, 'String', 'old clients keep sending category')
})
