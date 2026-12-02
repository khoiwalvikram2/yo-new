/**
 * A new account's username, for a player and for an agent alike (owner, 2026-11-18): small letters and digits
 * only, no spaces, no underscore, 3 to 50 characters, unique in the whitelabel. The server applies the same rules
 * (admin-backend domains/users/playerUsername.ts, domains/agents/agentUsernameValidation.ts) and is the one that
 * decides; these keep anything else from being typed in the first place.
 *
 * They are for a name given at creation. Accounts made before them keep the names they have.
 */
export const USERNAME_MIN = 3
export const USERNAME_MAX = 50

/** What the username box keeps of what was typed or pasted: capitals become small, everything else is dropped. */
export function cleanUsername(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, USERNAME_MAX)
}

/** Why a username cannot be used, in the words the form shows; null when it can. Uniqueness is the server's. */
export function usernameProblem(username: string): string | null {
  if (!username) return 'Username is required'
  if (!/^[a-z0-9]+$/.test(username)) return 'Username can only contain small letters and numbers'
  if (username.length < USERNAME_MIN) return `Username must be at least ${USERNAME_MIN} characters`
  if (username.length > USERNAME_MAX) return `Username must not exceed ${USERNAME_MAX} characters`
  return null
}

/** The line under an empty or valid username box. */
export const USERNAME_HELP = `Small letters and numbers only, no spaces. ${USERNAME_MIN}–${USERNAME_MAX} characters.`
