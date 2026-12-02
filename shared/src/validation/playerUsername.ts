/**
 * A new player's username, wherever the account is made: by an admin, by an agent, or by the player signing up on
 * the site (owner, 2026-11-18 and 2026-11-19). Small letters and digits only, no spaces, 3 to 50 characters,
 * stored trimmed and in small letters. The forms clean the input as it is typed; the same rules are applied on the
 * server, so a caller that skips the form cannot store anything else.
 *
 * Uniqueness (per tenant, ignoring case) is each backend's: the creation transaction checks it under a lock.
 *
 * These rules are for a username given at creation. Players created before them keep the names they have (some
 * carry capitals, an underscore or a space); nothing here is applied to an existing row.
 */

export const PLAYER_USERNAME_MIN = 3
export const PLAYER_USERNAME_MAX = 50

const ALLOWED = /^[a-z0-9]+$/
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'

/** Trimmed and lower-cased; anything that is not a string is no name at all. */
export function normalizePlayerUsername(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : ''
}

/** Why a normalised username cannot be used, in the words the forms show; null when it can. */
export function playerUsernameProblem(username: string): string | null {
  if (!username) return 'Username is required'
  if (!ALLOWED.test(username)) return 'Username can only contain small letters and numbers'
  if (username.length < PLAYER_USERNAME_MIN) return `Username must be at least ${PLAYER_USERNAME_MIN} characters`
  if (username.length > PLAYER_USERNAME_MAX) return `Username must not exceed ${PLAYER_USERNAME_MAX} characters`
  return null
}

/** A random username that passes the rules above, for a caller that gives none. */
export function generatePlayerUsername(length = 12): string {
  let out = ''
  for (let i = 0; i < length; i += 1) out += ALPHABET.charAt(Math.floor(Math.random() * ALPHABET.length))
  return out
}

/**
 * Whether a username has the shape the player site reads as a phone number at sign-in (6 to 15 digits). Such a name
 * is checked against the players' phones before it is given out: matching one, it would sign in as that phone.
 */
export function usernameLooksLikeAPhone(username: string): boolean {
  return /^[0-9]{6,15}$/.test(username)
}
