import { useQuery } from '@apollo/client'
import { CASINO_API_PROVIDERS, CASINO_GAMES, CASINO_VENDORS } from '@/lib/graphql/casino'
import { useAuthStore } from '@/shared/core/authStore'
import { useUIStore } from '@/shared/core/uiStore'
import { useCasinoStore } from '@/state/casinoStore'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import {
  casinoGameCounts,
  casinoScopeCountInput,
  casinoStats,
  isCoreModeView,
  isWhitelabelAdminRole,
  vendorVariables,
  type CasinoProvider,
  type CasinoVendor,
  type GamesPage,
} from '../casinoManagementModel'

interface ProviderData { casinoApiProviders: CasinoProvider[] }
interface VendorData { casinoVendors: CasinoVendor[] }
interface GamesData { casinoGames: GamesPage }

export function CasinoStatsCards() {
  const { selectedProviderId, selectedCategory, selectedVendorId } = useCasinoStore()
  const roles = useAuthStore((state) => state.roles)
  const isWhitelabelAdmin = isWhitelabelAdminRole(roles)
  const directorMode = useUIStore((state) => state.directorMode)
  const coreMode = isCoreModeView(roles, directorMode)
  const providersQ = useQuery<ProviderData>(CASINO_API_PROVIDERS, { errorPolicy: 'all' })
  /* B002: the cards read only with a provider, one category and a vendor all chosen, so the default All view said
     "Vendors 0" and "Games 0" over a table of 12,520 games. They now count the table's own scope (a whitelabel
     admin's tenant, or the chosen provider; the category and vendor when chosen), without its search, status or
     VIP filters: the whole catalogue by default, the narrowed figures once a category or vendor is chosen. */
  const vendorsQ = useQuery<VendorData>(CASINO_VENDORS, {
    // The vendor list's own read (CasinoDashboard), so the card shares its answer.
    variables: vendorVariables(selectedProviderId, selectedCategory, isWhitelabelAdmin),
    skip: !isWhitelabelAdmin && !selectedProviderId,
    errorPolicy: 'all',
  })
  const countInput = casinoScopeCountInput(selectedProviderId, selectedCategory, selectedVendorId, isWhitelabelAdmin)
  const countsReady = Boolean(selectedCategory) && (isWhitelabelAdmin || Boolean(selectedProviderId))
  const gamesQ = useQuery<GamesData>(CASINO_GAMES, {
    variables: { input: countInput },
    skip: !countsReady,
    fetchPolicy: 'cache-and-network',
    errorPolicy: 'all',
  })
  const enabledQ = useQuery<GamesData>(CASINO_GAMES, {
    variables: { input: { ...countInput, enabled: true } },
    skip: !countsReady,
    fetchPolicy: 'cache-and-network',
    errorPolicy: 'all',
  })

  const stats = {
    ...casinoStats(providersQ.data?.casinoApiProviders ?? [], vendorsQ.data?.casinoVendors ?? [], null, coreMode),
    ...casinoGameCounts(gamesQ.data?.casinoGames?.total, enabledQ.data?.casinoGames?.total),
  }
  // Each card waits only on the query that feeds it; a refetch keeps the figures it has.
  const providersPending = providersQ.loading && !providersQ.data
  const vendorsPending = vendorsQ.loading && !vendorsQ.data
  const gamesPending = (gamesQ.loading && !gamesQ.data) || (enabledQ.loading && !enabledQ.data)

  // Each segment marks itself busy while it waits.
  return (
    <StatStrip label="Casino statistics">
      <Stat
        variant="bare"
        label="API providers"
        value={stats.totalProviders}
        note={`${stats.activeProviders} active, ${stats.inactiveProviders} inactive`}
        loading={providersPending}
      />
      <Stat
        variant="bare"
        label="Vendors"
        value={stats.totalVendors}
        note={selectedVendorId ? '1 selected' : 'None selected'}
        loading={vendorsPending}
      />
      <Stat
        variant="bare"
        label="Games"
        value={stats.gamesTotal}
        note={coreMode
          ? `${stats.gamesEnabled} active, ${stats.gamesDisabled} blocked`
          : `${stats.gamesEnabled} enabled, ${stats.gamesDisabled} disabled`}
        loading={gamesPending}
      />
      <Stat
        variant="bare"
        label="Active rate"
        value={`${stats.activeRate}%`}
        note={`${stats.activeProviders} of ${stats.totalProviders}`}
        loading={providersPending}
      />
    </StatStrip>
  )
}
