/**
 * Which new players need a phone number (owner, 2026-11-18): every one except a CREDIT agent's player
 * (AGENT_CREDIT). That player is created with a username and a password by its agent, or by an admin for that
 * agent, and signs in to the player site with the username; it is asked for no phone. The create forms hide the
 * field for it, and the same rule is applied here, so a caller that skips the form gets the same answer.
 *
 * A phone that is given for such a player is still stored (and must still be unique in the tenant). Without one
 * the row holds NULL, never an empty string: an empty string would be one shared "phone" for every such player.
 *
 * What a player without a phone cannot do on the player site is everything that goes through an OTP: sign in by
 * code and reset its own password. Its agent or an admin resets the password for it.
 */

export function playerNeedsPhone(playerType: string | null | undefined): boolean {
  return playerType !== 'AGENT_CREDIT'
}

/** The phone as it was given: trimmed, or null when there is none. Anything that is not a string is none. */
export function playerPhoneOf(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const phone = raw.trim()
  return phone === '' ? null : phone
}
