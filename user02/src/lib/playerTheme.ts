// The whitelabel's player theme (App Configuration → Branding & Theme). user02 is Cinema Night (owner 2026-12-17: pink,
// not the gold an admin theme painted over it), so its colours are fixed in matchbook-tokens.css and the theme's colours
// are not applied here; the setting still gives the sports icon set. The default light/dark mode is a separate setting.
import { resolvePlayerTheme, type PlayerTheme } from '../../../shared/src/theme/playerTheme'
import { resolveSportsIconStyle, type SportsIconStyle } from '../../../shared/src/theme/sportsIcons'

export const PLAYER_THEME_STYLE_ID = 'mb-player-theme'

/** The `playerTheme` app setting as user-backend sends it (a JSON string), or an already parsed object. */
export function parsePlayerThemeSetting(value: unknown): PlayerTheme | null {
  if (typeof value !== 'string') return resolvePlayerTheme(value)
  try {
    return resolvePlayerTheme(JSON.parse(value))
  } catch {
    return null
  }
}

/** Cinema Night keeps its own colours: an admin theme's colour block is never written, and one left from before
 *  (an older build) is removed. The parameter stays so every caller keeps working. */
export function applyPlayerTheme(_theme: PlayerTheme | null | undefined, doc: Document = document): void {
  doc.getElementById(PLAYER_THEME_STYLE_ID)?.remove()
}

export function playerSportsIconStyle(theme: PlayerTheme | null | undefined): SportsIconStyle {
  return resolveSportsIconStyle(theme?.sportsIconStyle)
}
