import type { ReactNode } from 'react'
import type { CasinoMainCategory } from '@/state/casinoStore'
import { Combobox, type ListboxOption } from '@/ui/components/Combobox'
import { FilterBar } from '@/ui/components/FilterBar'
import { Select } from '@/ui/components/Select'
import { STATUS_OPTIONS } from '../casinoManagementModel'
import styles from '../ManagementPage.module.css'

interface ScopeControlsProps {
  /** The games search, the bar's one search field. */
  search: ReactNode
  selectedProviderId: string | null
  selectedCategory: CasinoMainCategory | null
  selectedVendorId: string | null
  selectedVipTierId: string | null
  enabled: boolean | null
  providersOptions: ListboxOption[]
  vendorOptions: ListboxOption[]
  vipTierOptions: ListboxOption[]
  setProvider: (value: string | null) => void
  setVendor: (value: string | null) => void
  setVipTier: (value: string | null) => void
  setEnabled: (value: boolean | null) => void
  isWhitelabelAdmin?: boolean
}

export function ScopeControls({
  search,
  selectedProviderId,
  selectedCategory,
  selectedVendorId,
  selectedVipTierId,
  enabled,
  providersOptions,
  vendorOptions,
  vipTierOptions,
  setProvider,
  setVendor,
  setVipTier,
  setEnabled,
  isWhitelabelAdmin = false,
}: ScopeControlsProps) {
  // The dashboard picks the first API provider on load, so only a different provider counts as a filter;
  // clearing goes back to that provider rather than to none, which would empty the games list.
  const defaultProviderId = isWhitelabelAdmin ? null : (providersOptions[0]?.value ?? null)
  const providerChanged = !isWhitelabelAdmin && selectedProviderId !== defaultProviderId
  const activeCount = [providerChanged, selectedVendorId, selectedVipTierId, enabled !== null].filter(Boolean).length
  const clearFilters = () => {
    if (providerChanged) setProvider(defaultProviderId)
    setVendor(null)
    setVipTier(null)
    setEnabled(null)
  }
  return (
    <FilterBar label="Scope filters" activeCount={activeCount} onClearAll={clearFilters} search={search} className={styles.scope}>
      {!isWhitelabelAdmin ? (
        <Combobox
          label="API provider"
          hideLabel
          size="sm"
          placeholder="API provider"
          options={providersOptions}
          value={selectedProviderId}
          onChange={(value) => setProvider(value)}
          clearable
        />
      ) : null}
      <Combobox
        label="Vendor"
        hideLabel
        size="sm"
        placeholder={selectedCategory ? 'All vendors' : 'Select category first'}
        options={vendorOptions}
        value={selectedVendorId}
        onChange={(value) => setVendor(value)}
        clearable
        disabled={!selectedCategory || (!isWhitelabelAdmin && !selectedProviderId)}
      />
      <Combobox
        label="VIP tier"
        hideLabel
        size="sm"
        placeholder="All VIP tiers"
        options={vipTierOptions}
        value={selectedVipTierId}
        onChange={(value) => setVipTier(value)}
        clearable
      />
      <Select
        label="Status"
        hideLabel
        size="sm"
        value={enabled === null ? 'all' : enabled ? 'active' : 'inactive'}
        options={STATUS_OPTIONS}
        onChange={(value) => setEnabled(value === 'all' ? null : value === 'active')}
      />
    </FilterBar>
  )
}
