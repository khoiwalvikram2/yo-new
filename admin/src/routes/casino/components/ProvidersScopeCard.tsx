import React from 'react'
import { useQuery } from '@apollo/client'
import { PROVIDERS_WITH_VENDORS } from '@/lib/graphql/casino'
import type { ProviderWithVendors } from '@/modules/casino/types'
import { useCasinoScopeStore, type CasinoScope } from '@/state/casinoScopeStore'
import { Card } from '@/ui/components/Card'
import { Combobox } from '@/ui/components/Combobox'
import { Tabs } from '@/ui/components/Tabs'
import { tabId, tabPanelId } from '@/ui/components/tabIds'
import { toVendorRows, type Option } from '../providersPageModel'
import styles from '../ProvidersPage.module.css'

const SCOPE_TABS_ID = 'casino-scope'

/* The page's one table card. Its head holds the scope tabs (Providers or Vendors, each with its count once the
   list has loaded) and, on the vendors scope, the provider filter; the body is the chosen scope's table. The
   card has no title: the tabs say what the table lists. */
export function ProvidersScopeCard({
  providerOptions,
  children,
}: {
  providerOptions: Option[]
  children: React.ReactNode
}) {
  const { scope, setScope, selectedProviderId, setProviderId } = useCasinoScopeStore()
  const { data } = useQuery(PROVIDERS_WITH_VENDORS, { errorPolicy: 'all', fetchPolicy: 'cache-and-network' })
  const providers: ProviderWithVendors[] | undefined = data?.providersWithVendors

  const providerCount = providers?.length
  const vendorCount = React.useMemo(
    () => (providers ? toVendorRows(providers, selectedProviderId).length : undefined),
    [providers, selectedProviderId],
  )

  return (
    <Card body="table">
      <div className={styles.scopeHead}>
        <Tabs<CasinoScope>
          label="Scope selector"
          idPrefix={SCOPE_TABS_ID}
          variant="segmented"
          size="sm"
          value={scope}
          items={[
            { value: 'providers', label: 'Providers', count: providerCount },
            { value: 'vendors', label: 'Vendors', count: vendorCount },
          ]}
          onChange={setScope}
        />
        {scope === 'vendors' && (
          <Combobox
            label="Filter by provider"
            hideLabel
            placeholder="All providers"
            clearable
            size="sm"
            options={providerOptions}
            value={selectedProviderId ?? null}
            onChange={(v) => setProviderId(v ?? undefined)}
            className={styles.scopeProvider}
          />
        )}
      </div>
      <div role="tabpanel" id={tabPanelId(SCOPE_TABS_ID, scope)} aria-labelledby={tabId(SCOPE_TABS_ID, scope)}>
        {children}
      </div>
    </Card>
  )
}
