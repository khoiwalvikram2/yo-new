import { releaseRollOverBonusToCash } from './bonusService.js'

/**
 * A Roll Over card with Wagering 0 releases on activation (owner, 2026-12-12: "Activate pe turant release").
 *
 * The admin allows Wagering 0 for Roll Over. Such a card has no wagering to do, but completion needed a requirement
 * above 0 and the expiry skipped it, so it sat active, its money in the bonus wallet, forever. Now:
 *  - activating it (player or admin, activate or switch: bonusAwardActivation.ts, bonusAwardSwitch.ts) completes it
 *    at once, in the activation's transaction: a 'bonus' card, credited to the bonus wallet as any card, is released
 *    per its release type exactly as a completed card is (releaseRollOverBonusToCash); a 'main' card, which credits
 *    nothing on activation, pays its amount into the main wallet (releaseMainWalletBonus, through the same call);
 *  - a card already stuck (active, Roll Over, wagering_req 0, not completed) is completed and released by the expiry
 *    run (bonusExpiry.ts: the 15-minute job and the lazy per-player run).
 * Both run with the player's wallet row locked, and the release itself only pays a card that is not completed yet.
 */

/** True for a Roll Over card that has no wagering to do. */
export function completesOnActivation(distributionType: string | null | undefined, wageringReq: unknown): boolean {
  if (distributionType !== 'roll_over') return false
  // A missing requirement is none (the column defaults to 0); an unreadable one is not taken for none.
  const req = wageringReq == null || wageringReq === '' ? 0 : Number(wageringReq)
  return Number.isFinite(req) && req <= 0
}

/**
 * Inside the transaction that holds the player's wallet lock, after the card was made active: completes and releases
 * it. releaseRollOverBonusToCash routes a 'main' card to releaseMainWalletBonus.
 */
export async function releaseZeroWageringCard(
  tx: any,
  params: { userId: number; tenant: string; awardId: number },
): Promise<void> {
  await releaseRollOverBonusToCash(params.userId, params.tenant, params.awardId, tx)
}
