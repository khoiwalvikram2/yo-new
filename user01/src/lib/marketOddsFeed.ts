import { getMarketOddsSnapshot } from '@/lib/api/user'
import { createMarketOddsPoller } from '@/lib/marketOddsPoller'

/** The one poller every match row shares, so rows due together go out as one request. */
export const marketOddsPoller = createMarketOddsPoller({
  fetchMarkets: async codes => {
    const res = await getMarketOddsSnapshot(codes)
    return Array.isArray(res.data) ? res.data : []
  },
})
