/**
 * Whether a player has used a campaign as many times as its Usage Per Player allows. Null or absent is no cap,
 * "Unlimited" (owner 2026-12-14: the create form starts there), as the deposit and claim paths already read it.
 */
export function usageLimitReached(existingAwards: number, usagePerPlayer: number | null | undefined): boolean {
  if (usagePerPlayer == null) return false
  return existingAwards >= usagePerPlayer
}
