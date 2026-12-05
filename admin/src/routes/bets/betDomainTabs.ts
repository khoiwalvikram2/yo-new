import type { TabItem } from '@/ui/components/Tabs'
import { BET_DOMAIN_OPTIONS, type BetDomain } from './betListModel'

/** The domain switch is the table card's tab strip; the table is its panel. */
export const BET_DOMAIN_TABS_ID = 'bet-domain'

export const BET_DOMAIN_TABS: readonly TabItem<BetDomain>[] = BET_DOMAIN_OPTIONS.map(({ value, label }) => ({ value, label }))
