/**
 * The words a player sees when claiming a bonus fails (owner, 2026-12-12).
 *
 * claimBonusCampaign and redeemBonusCode (userAppRepo.ts) answered a failure with the error's own text, so a database
 * failure inside the award reached the player as raw SQL: awardBonus (shared bonusService.ts) catches its errors and
 * returns the driver's "Failed query: insert into ... params: ..." as its message. Now:
 *  - a known refusal is a BonusClaimRefusal and is shown as it is;
 *  - an awardBonus refusal is put in the player's words (bonusAwardFailure);
 *  - anything else shows BONUS_CLAIM_GENERIC_MESSAGE, and the real error is logged on the server.
 */

export const BONUS_CLAIM_GENERIC_MESSAGE = 'Could not claim this bonus. Please try again.'

/** A refusal the player may read: its message is shown as it is. */
export class BonusClaimRefusal extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BonusClaimRefusal'
  }
}

/** awardBonus's refusals (its result.message, from checkUserEligibility included), in the player's words. */
const AWARD_REFUSALS: Record<string, string> = {
  'Campaign not found': 'Campaign not found or not claimable',
  'Campaign is not active': 'This bonus is not active',
  'Deposit condition not met': 'Your deposit does not meet this bonus\'s condition',
  'Invalid bonus amount': 'This bonus has no amount to give',
  'A main wallet wagering bonus needs a deposit amount': 'This bonus is given on a deposit',
  'User not eligible': 'You are not eligible for this bonus',
  'Bonuses are disabled for this user': 'Bonuses are not available for your account',
  'Excluded from this campaign': 'This bonus is not available for your account',
  'Excluded from this campaign (agent)': 'This bonus is not available for your account',
  'Usage limit reached': 'You have reached the usage limit for this bonus',
  'Campaign player limit reached': 'This bonus has reached its player limit',
  'Daily first deposit bonus already granted today': 'You have already received this bonus today',
  'Already awarded': 'You have already claimed this bonus',
}

/**
 * The error to throw for an awardBonus result that is not a success: a BonusClaimRefusal in the player's words for a
 * known refusal; a plain Error (logged, never shown) for anything else, such as a database error's text.
 */
export function bonusAwardFailure(message: string | null | undefined): Error {
  const text = message ?? ''
  const refusal = AWARD_REFUSALS[text]
  if (refusal) return new BonusClaimRefusal(refusal)
  return new Error(text || 'awardBonus failed without a message')
}

function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  // Drizzle wraps a driver error in "Failed query: <sql> params: <values>": keep both, the driver's message first.
  const cause = (error as { cause?: unknown }).cause
  return cause instanceof Error ? `${cause.message} | ${error.message}` : error.message
}

/** The message to answer a failed claim with. Logs the real error unless it is a refusal the player may read. */
export function bonusClaimErrorMessage(error: unknown, where: 'claimBonusCampaign' | 'redeemBonusCode'): string {
  if (error instanceof BonusClaimRefusal) return error.message
  console.error(`[bonus] ${where} failed:`, describeError(error))
  return BONUS_CLAIM_GENERIC_MESSAGE
}
