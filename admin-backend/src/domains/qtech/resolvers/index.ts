import { and, eq, inArray } from 'drizzle-orm'
import { QTECH_PROVIDER_KEY } from '@shared/casino/qtechCatalogue.js'
import { casinoApiProviders, casinoGames } from '@shared/db/schema.js'
import { db } from '@src/db/client.js'
import { qtechReportingClient } from '@src/services/qtechReportingClient.js'
import { getWhitelabelCurrency, getWhitelabelTimezone } from '@src/shared/whitelabelConfig.js'
import { requireQtechAccess, resolveQtechPlayer } from '../qtechScope.js'
import { createQtechQueryResolvers } from './qtechQueries.js'
import { qtechResolveResolvers } from './qtechResolveResolvers.js'

/** QT game id (casino_games.external_id of the QTech provider) → the game's name. */
export async function qtechGameNames(gameIds: string[]): Promise<Map<string, string>> {
  if (gameIds.length === 0) return new Map()
  const rows = await db
    .select({ externalId: casinoGames.externalId, name: casinoGames.name })
    .from(casinoGames)
    .innerJoin(casinoApiProviders, eq(casinoApiProviders.id, casinoGames.apiProviderId))
    .where(and(eq(casinoApiProviders.key, QTECH_PROVIDER_KEY), inArray(casinoGames.externalId, gameIds)))
  return new Map(rows.map((row) => [row.externalId, row.name]))
}

export const qtechResolvers = {
  Query: {
    ...createQtechQueryResolvers({
      client: qtechReportingClient,
      requireAccess: requireQtechAccess,
      resolvePlayer: resolveQtechPlayer,
      timeZoneOf: getWhitelabelTimezone,
      currencyOf: getWhitelabelCurrency,
      gameNames: qtechGameNames,
      now: () => new Date(),
    }),
    ...qtechResolveResolvers.Query,
  },
  Mutation: qtechResolveResolvers.Mutation,
}
