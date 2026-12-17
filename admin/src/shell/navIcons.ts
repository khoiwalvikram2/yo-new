import { DASH_ICON, NAV_SOLAR } from '@/ui/duotone/meanings'
import { solarIcon } from '@/ui/duotone/solarIcon'
import type { NavIcon } from './shellTypes'

const POINT = solarIcon(DASH_ICON.point)

/** The `fa-solid fa-*` keys of the navigation, drawn in Solar bold duotone (NAV_SOLAR). Read only via `navIcon()`: indexing skips its `Object.hasOwn` guard. */
export const NAV_ICONS: Readonly<Record<string, NavIcon>> = Object.fromEntries(
  Object.entries(NAV_SOLAR).map(([key, name]) => [key, solarIcon(name)]),
)

/** Same normalisation the old IconRenderer used (IconRenderer.tsx:143). */
export function faKey(fa: string): string {
  return fa.trim().replace(/^fa-solid fa-/, '').replace(/^fa-/, '')
}

export function navIcon(fa: string | null | undefined): NavIcon {
  if (!fa) return POINT
  const key = faKey(fa)
  return Object.hasOwn(NAV_ICONS, key) ? NAV_ICONS[key] : POINT
}
