/**
 * A new player's username, on the signup form (owner, 2026-11-19: the rule every new account follows, the admin's
 * and the agent's create forms included). Small letters and digits only, no spaces, 3 to 50 characters, unique in
 * the whitelabel. The server applies the same rule (shared/src/validation/playerUsername.ts) and decides; these
 * keep anything else from being typed in the first place.
 */
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 50;

/** What the username box keeps of what was typed or pasted: capitals become small, everything else is dropped. */
export function cleanUsername(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, USERNAME_MAX);
}

/** Whether a username follows the rule. Uniqueness is the server's. */
export function usernameFollowsRule(username: string): boolean {
  return /^[a-z0-9]+$/.test(username) && username.length >= USERNAME_MIN && username.length <= USERNAME_MAX;
}
