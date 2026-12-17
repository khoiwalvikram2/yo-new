import { graphqlRequest } from '@/lib/graphqlClient'

/**
 * The provider's live score JSON for an event code (sports_events.event_code), through the server: the provider
 * answers only the server's whitelisted IP, never a browser. Null when the site has no scorecard or there is no score.
 */
export async function getSportsScorecard(eventCode: string): Promise<unknown | null> {
  const response = await graphqlRequest<{ sportsScorecard: { meta: { code: number; message?: string }; data: unknown } }>(`
    query SportsScorecard($eventCode: String!) {
      sportsScorecard(eventCode: $eventCode) { meta { code message } data }
    }
  `, { eventCode })
  const result = response.sportsScorecard
  return result?.meta?.code === 200 ? result.data ?? null : null
}
