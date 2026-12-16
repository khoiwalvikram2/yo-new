import { and, desc, eq, inArray } from 'drizzle-orm'
import { bonusAwards, bonusCampaigns } from '../db/schema.js'
import type { SharedDb } from '../db/registry.js'
import { releaseRollOverBonusToCash } from '../services/bonusService.js'
import { cardWageringWallet } from '../services/bonusWageringWallet.js'
import { addCardWagering, claimWageringContribution, reverseCardWagering, subtractCardWagering } from '../services/bonusWageringContributions.js'
import { moneyDecimal } from './rules.js'

export async function activeMatkaBonus(tx: SharedDb, tenant: string, userId: number, marketId: string) {
  const candidates = await tx.select({ award: bonusAwards, campaign: bonusCampaigns }).from(bonusAwards)
    .innerJoin(bonusCampaigns, and(eq(bonusCampaigns.id, bonusAwards.campaignId), eq(bonusCampaigns.tenant, tenant)))
    .where(and(eq(bonusAwards.userId, userId), eq(bonusAwards.status, 'active'), inArray(bonusAwards.domain, ['matka', 'global']))).orderBy(desc(bonusAwards.awardedAt)).for('update')
  for (const candidate of candidates) {
    const { award, campaign } = candidate, rules = campaign.rulesJson || {}
    const now = new Date()
    // A main-wallet card (Wagering Wallet 'main') never funds a bonus-wallet bet: its money is not in the bonus wallet
    // and bonus-wallet stakes do not count toward it.
    if (cardWageringWallet(award.wageringWallet) === 'main') continue
    if (campaign.status !== 'active' || campaign.validFrom && campaign.validFrom > now || campaign.validTo && campaign.validTo < now || campaign.startDate && campaign.startDate > now || campaign.endDate && campaign.endDate < now) continue
    if (award.firstDepositRequired && !award.firstDepositUnlocked) continue
    if (Array.isArray(rules.matkaGameIds) && rules.matkaGameIds.length && !rules.matkaGameIds.includes(marketId)) continue
    return candidate
  }
  throw new Error('No active bonus is available for this Matka market')
}

/** Pin wagering to the award which funded the bet; never advance every active award.
 *  - Settlement counts the stake once per bet (betRef 'matka:<bet id>', bonusWageringContributions.ts): a re-declared
 *    result does not count it twice. The increment is atomic and completes the card in the same statement; only that
 *    completion releases a roll_over bonus.
 *  - A card no longer active earns nothing and gives nothing back: an expired or cancelled card is over, and a card
 *    that completed keeps its wagering and its paid release while the result correction goes ahead (owner
 *    2026-12-12: no claw-back, never block a correction).
 *  - A rollback (reverse) takes back what the bet counted from a card still active and marks its row reversed, so
 *    the re-declare counts it once again. A bet settled before 0027 has no row: its stake is taken back as before.
 * Runs inside the settlement's transaction, after the player's wallet lock. */
export async function updateMatkaBonusWagering(tx: SharedDb, args: { tenant: string; userId: number; awardId: number; stake: bigint; betRef?: string; reverse?: boolean }) {
  const [row] = await tx.select({ award: bonusAwards, campaign: bonusCampaigns }).from(bonusAwards)
    .innerJoin(bonusCampaigns, and(eq(bonusCampaigns.id, bonusAwards.campaignId), eq(bonusCampaigns.tenant, args.tenant)))
    .where(and(eq(bonusAwards.id, args.awardId), eq(bonusAwards.userId, args.userId))).for('update').limit(1)
  // A card that no longer exists (matka_bets.bonus_award_id has no foreign key) is a closed card: nothing to count or
  // to give back, and the result or its correction goes ahead.
  if (!row) return
  const { award, campaign } = row
  // A bonus-wallet stake never counts toward a main-wallet card, so there is nothing to add or to reverse.
  if (cardWageringWallet(award.wageringWallet) === 'main') return
  // An expired, cancelled or completed card earns no more wagering (counting it could complete an expired card and
  // release it to cash) and gives none back.
  if (award.status !== 'active') return
  const amount = moneyDecimal(args.stake)
  if (args.reverse) {
    if (args.betRef) await reverseCardWagering(tx, { awardId: award.id, betRef: args.betRef, legacyAmount: amount })
    else await subtractCardWagering(tx, award.id, amount)
    return
  }
  if (args.betRef && !(await claimWageringContribution(tx, award.id, args.betRef, amount))) return
  const written = await addCardWagering(tx, award.id, amount)
  if (written?.status === 'completed' && (award.distributionType || campaign.distributionType) === 'roll_over') await releaseRollOverBonusToCash(args.userId, args.tenant, award.id, tx)
}

/**
 * The players among `userIds` who hold an active main-wallet card of this tenant (Wagering Wallet 'main'): only their
 * main (cash) wallet Matka stakes can count toward a card, so settlement asks updateBonusWagering for those alone
 * instead of reading every settled player's cards.
 */
export async function playersWithActiveMainWalletCard(tx: SharedDb, tenant: string, userIds: number[]): Promise<Set<number>> {
  if (userIds.length === 0) return new Set()
  const rows: { userId: number }[] = await tx.select({ userId: bonusAwards.userId }).from(bonusAwards)
    .innerJoin(bonusCampaigns, and(eq(bonusCampaigns.id, bonusAwards.campaignId), eq(bonusCampaigns.tenant, tenant)))
    .where(and(inArray(bonusAwards.userId, [...new Set(userIds)]), eq(bonusAwards.status, 'active'), eq(bonusAwards.wageringWallet, 'main')))
  return new Set(rows.map((r) => r.userId))
}
