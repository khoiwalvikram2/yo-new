import { getSportsAdapters } from '@src/adapters/sportsRegistry.js'
import { completeAutoRun, createAutoRun, getSportById, upsertEvent, upsertLeague, upsertMarket, upsertRunner } from '@src/repos/sports/sportsRepo.js'
import { markAutoConfigFailure, markAutoConfigRunning, markAutoConfigSuccess, providerLeagueCodes } from '@src/repos/sports/sportsAutoConfigRepo.js'
import type { AutoIngestionDeps } from './autoIngestion.js'

/** One feed request may take this long; a hung gateway must not hold the scheduled worker forever. */
const FEED_TIMEOUT_MS = 20_000

function withTimeout<T>(work: Promise<T>, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Sports feed timed out (${what})`)), FEED_TIMEOUT_MS)
  })
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer))
}

/** The sports feed adapter and the sports DB, as runAutoIngestion uses them. */
export function createAutoIngestionDeps(): AutoIngestionDeps {
  const [adapter] = getSportsAdapters('SportsProviderA')
  return {
    now: Date.now,
    getSportCode: async (sportId) => String((await getSportById(sportId))?.sportCode ?? ''),
    resolveLeagueCodes: (values) => providerLeagueCodes(values),
    listLeagues: (sportCode) => withTimeout(adapter.listLeagues({ sportCode }), 'leagues'),
    listEvents: (leagueId) => withTimeout(adapter.listEvents({ leagueId }), 'events'),
    listMarkets: (eventId) => withTimeout(adapter.listMarkets({ eventId }), 'markets'),
    upsertLeague: (input) => upsertLeague(input),
    upsertEvent: (input) => upsertEvent(input),
    upsertMarket: (input) => upsertMarket(input),
    upsertRunner: (input) => upsertRunner(input),
    startRun: async (whitelabelId, sportId) => {
      const runId = await createAutoRun({ whitelabelId, sportId })
      await markAutoConfigRunning(whitelabelId, sportId)
      return runId
    },
    finishRun: async (runId, whitelabelId, sportId, summary) => {
      await completeAutoRun({ runId, ...summary })
      if (summary.status === 'success') await markAutoConfigSuccess(whitelabelId, sportId)
      else await markAutoConfigFailure(whitelabelId, sportId)
    },
  }
}
