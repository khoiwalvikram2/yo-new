/**
 * A stored bonus card as the GraphQL PlayerBonus type (players.graphql): the one mapping for the playerBonuses list
 * and for the card grantPlayerBonus, grantSpecialBonus and revokePlayerBonus return. Those payloads were built by hand
 * and left out non-null fields (campaignId, domain, the first-deposit flags, wageringWallet), so a client asking for
 * one of them got a null error and no card (owner, 2026-12-12). `campaign` is resolved by PlayerBonus.campaign.
 */
import { getPlayerBonusRow, type PlayerBonusRow } from '@/repos/marketing/bonusesRepo.js'

export function playerBonusGraphql(r: PlayerBonusRow) {
  return {
    id: String(r.id),
    campaignId: r.campaignId,
    type: r.type,
    name: r.name,
    domain: r.domain,
    amount: Number(r.amount),
    currency: r.currency,
    status: r.status,
    distributionType: r.distributionType,
    grantedAt: r.grantedAt?.toISOString?.() ?? new Date().toISOString(),
    completedAt: r.completedAt?.toISOString?.() ?? null,
    expiresAt: r.expiresAt,
    triggerAmount: r.triggerAmount,
    wageringRequirement: r.wageringRequirement,
    wageringCompleted: r.wageringCompleted,
    wageringRemaining: r.wageringRemaining,
    firstDepositRequired: r.firstDepositRequired,
    firstDepositUnlocked: r.firstDepositUnlocked,
    contributionRules: r.contributionRules,
    // The card's own Wagering Wallet ('bonus' for a card made before the setting), not its campaign's.
    wageringWallet: r.wageringWallet,
  }
}

/** The stored card for a mutation payload, read back after the change; null if it cannot be read in this tenant. */
export async function storedPlayerBonus(userId: number, awardId: number, tenant: string) {
  const row = await getPlayerBonusRow(userId, awardId, tenant)
  return row ? playerBonusGraphql(row) : null
}
