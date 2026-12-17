import { solarIcon } from '@/ui/duotone/solarIcon'
import { DASH_ICON } from '@/ui/duotone/meanings'
import type { NavIcon } from './shellTypes'

export interface SectionMeta {
  title: string
  subtitle: string | null
  icon: NavIcon
}

/**
 * Spec "Sections — sectionMeta.ts" table, verbatim.
 * @internal Read only via `sectionMetaFor()`. Direct indexing (`SECTION_META[key]`) skips the
 * `Object.hasOwn` guard and can return an inherited `Object.prototype` value (e.g. `constructor`)
 * for a key not actually in this table.
 */
export const SECTION_META: Readonly<Record<string, SectionMeta>> = {
  overview: { title: 'Analytics', subtitle: 'Understand your business', icon: solarIcon(DASH_ICON.chart) },
  trading: { title: 'Trading', subtitle: 'Overview, markets and bets', icon: solarIcon(DASH_ICON.game) },
  userManagement: { title: 'Users', subtitle: 'Players and agents', icon: solarIcon(DASH_ICON.user) },
  marketing: { title: 'Marketing', subtitle: 'Bonuses, referrals and VIP', icon: solarIcon(DASH_ICON.growth) },
  finance: { title: 'Finance', subtitle: 'Money in and money out', icon: solarIcon(DASH_ICON.wallet) },
  reporting: { title: 'Reporting', subtitle: 'Numbers you can export', icon: solarIcon(DASH_ICON.report) },
  system: { title: 'System', subtitle: 'Access and configuration', icon: solarIcon(DASH_ICON.gear) },
}

/** A key not in the table uses the section's own label, no subtitle and IconPoint. */
export function sectionMetaFor(key: string, fallbackLabel: string): SectionMeta {
  return Object.hasOwn(SECTION_META, key)
    ? SECTION_META[key]
    : { title: fallbackLabel, subtitle: null, icon: solarIcon(DASH_ICON.point) }
}
