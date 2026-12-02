/**
 * A player's username, as the admin and agent create forms take it (owner, 2026-11-18): small letters and digits
 * only, no spaces, 3 to 50 characters. The rule itself lives in shared (shared/src/validation/playerUsername.ts) so
 * that the player site's signup applies the very same one (owner, 2026-11-19).
 *
 * Uniqueness (per tenant, ignoring case) is the repo's: validateUsernameUniqueness on the creation
 * transaction, isPlayerUsernameAvailable for the form's check when the username box is left.
 */
export {
  PLAYER_USERNAME_MAX,
  PLAYER_USERNAME_MIN,
  generatePlayerUsername,
  normalizePlayerUsername,
  playerUsernameProblem,
  usernameLooksLikeAPhone,
} from '@shared/validation/playerUsername.js'
