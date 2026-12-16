import { DateTime } from 'luxon'
import { and, eq, or, sql } from 'drizzle-orm'
import { bonusAwards, bonusCampaigns, depositRequests, ledgerEntries, wallets } from '../db/schema.js'
import { createWalletLedgerEntry } from './walletLedgerService.js'
import { assertPlayerMayReceiveBonus, type BonusActivationWalletRow } from './bonusAwardActivation.js'
import { cancelDepositSiblingCards, lockDepositCardForClaim } from './bonusDepositCards.js'
import { cardWageringWallet } from './bonusWageringWallet.js'
import { findActiveBonusAward, lockPlayerWalletForBonusClaim } from './bonusActivationLock.js'
import { completesOnActivation, releaseZeroWageringCard } from './bonusZeroWagering.js'

export type SwitchBonusAwardCoreDeps = {
  newBonusId: number
  userId: number
  tenant: string
  db: {
    select: (...args: unknown[]) => unknown
    transaction: <T>(fn: (tx: any) => Promise<T>) => Promise<T>
  }
  ensureWallet: (userId: number, tenant: string, currency?: string) => Promise<BonusActivationWalletRow>
  getWhitelabelCurrency: (tenant: string) => Promise<string>
}

/**
 * Cancels current active bonus (zeros bonus wallet, unless it is a main-wallet card, whose money was never there) and
 * activates the pending card (a main-wallet card credits nothing on activation, bonusWageringWallet.ts).
 * Matches user-backend `switchBonusAward`. One card per deposit (bonusDepositCards.ts): the same transaction cancels
 * the other pending cards of the new card's deposit, and refuses a card that is no longer pending once its deposit's
 * cards are locked, leaving the active card as it was.
 *
 * One active card at a time, race-safe (bonusActivationLock.ts): the transaction first locks the player's wallet row,
 * and the card it cancels is the one active under that lock, so two switches (or a switch and an activation) at once
 * leave one active card; the balances it writes from are the locked row's. A Roll Over card with Wagering 0
 * (bonusZeroWagering.ts) is completed and released in the same transaction.
 */
export async function switchBonusAwardCore(deps: SwitchBonusAwardCoreDeps): Promise<void> {
  const { newBonusId, userId, tenant, db, ensureWallet, getWhitelabelCurrency } = deps

  // Checked before anything moves: a refused switch must not cancel the current card either (PLA-07).
  if ((await assertPlayerMayReceiveBonus(db, userId, tenant)) === 'not_found') {
    throw new Error('Bonus not found or not in pending status')
  }

  const newBonusWithCampaign = await (db as any)
    .select({
      id: bonusAwards.id,
      status: bonusAwards.status,
      amount: bonusAwards.amount,
      currency: bonusAwards.currency,
      campaignId: bonusAwards.campaignId,
      firstDepositRequired: bonusAwards.firstDepositRequired,
      firstDepositUnlocked: bonusAwards.firstDepositUnlocked,
      distributionTypeAward: bonusAwards.distributionType,
      distributionTypeCampaign: bonusCampaigns.distributionType,
      expiryBonusDays: bonusCampaigns.expiryBonusDays,
      awardedAt: bonusAwards.awardedAt,
      wageringWallet: bonusAwards.wageringWallet,
      wageringReq: bonusAwards.wageringReq,
    })
    .from(bonusAwards)
    .innerJoin(bonusCampaigns, and(eq(bonusCampaigns.id, bonusAwards.campaignId), eq(bonusCampaigns.tenant, tenant)))
    .where(and(eq(bonusAwards.id, newBonusId), eq(bonusAwards.userId, userId), eq(bonusAwards.status, 'pending')))
    .limit(1)
    .then(
      (
        rows: {
          id: number
          status: string
          amount: string | null
          currency: string | null
          campaignId: number
          firstDepositRequired: boolean | null
          firstDepositUnlocked: boolean | null
          distributionTypeAward: string | null
          distributionTypeCampaign: string | null
          expiryBonusDays: unknown
          awardedAt: Date | null
          wageringWallet: string | null
          wageringReq: string | null
        }[],
      ) => rows[0],
    )

  if (!newBonusWithCampaign) {
    throw new Error('Bonus not found or not in pending status')
  }

  if (newBonusWithCampaign.firstDepositRequired) {
    const approvedDeposit = await (db as any)
      .select({ id: depositRequests.id })
      .from(depositRequests)
      .where(
        and(
          eq(depositRequests.userId, userId),
          eq(depositRequests.tenant, tenant),
          eq(depositRequests.status, 'APPROVED'),
        ),
      )
      .limit(1)
      .then((rows: { id: number }[]) => rows[0])

    if (!approvedDeposit) {
      const walletForCheck = await ensureWallet(userId, tenant)
      const depositLedgerEntry = await (db as any)
        .select({ id: ledgerEntries.id })
        .from(ledgerEntries)
        .where(
          and(
            eq(ledgerEntries.walletId, walletForCheck.id),
            eq(ledgerEntries.tenant, tenant),
            eq(ledgerEntries.type, 'credit'),
            or(
              sql`${ledgerEntries.meta}->>'type' = 'deposit'`,
              sql`${ledgerEntries.meta}->>'type' = 'admin_adjustment'`,
            ),
          ),
        )
        .limit(1)
        .then((rows: { id: number }[]) => rows[0])

      if (!depositLedgerEntry) {
        throw new Error('Make a deposit first to activate this bonus.')
      }
    }
  }

  const rawExpiryDays = newBonusWithCampaign.expiryBonusDays ?? null
  const expiryDays = typeof rawExpiryDays === 'number' ? rawExpiryDays : Number(rawExpiryDays)
  if (Number.isFinite(expiryDays) && expiryDays >= 1 && newBonusWithCampaign.awardedAt) {
    const expiryDate = DateTime.fromJSDate(new Date(newBonusWithCampaign.awardedAt), { zone: 'Asia/Kolkata' })
      .plus({ days: Math.floor(expiryDays) })
      .toJSDate()
    if (new Date() > expiryDate) {
      throw new Error('Bonus has expired')
    }
  }

  // The wallet row the transaction locks first (bonusActivationLock.ts) must exist.
  await ensureWallet(userId, tenant)

  await (db as any).transaction(async (tx: any) => {
    // One switch or activation per player at a time: lock the player's wallet row, then read the card active now.
    const wallet = await lockPlayerWalletForBonusClaim(tx, { userId, tenant })
    const currentBonusBalance = Number(wallet.bonus || 0)
    const currentActiveBonus = await findActiveBonusAward(tx, userId)
    // Only a bonus-wallet card has money in the bonus wallet to forfeit; a main-wallet card's money was never there.
    const currentHoldsBonusWallet = currentActiveBonus != null && cardWageringWallet(currentActiveBonus.wageringWallet) === 'bonus'

    // One card per deposit: lock the new card's deposit cards and confirm it is still pending before the old card is
    // cancelled or anything moves. The old card does not count as taken when it is of the same deposit.
    const { depositRef } = await lockDepositCardForClaim(tx, {
      awardId: newBonusId,
      userId,
      replacingAwardId: currentActiveBonus?.id ?? null,
    })

    if (currentActiveBonus) {
      await tx
        .update(bonusAwards)
        .set({ status: 'cancelled', completedAt: new Date() })
        .where(eq(bonusAwards.id, currentActiveBonus.id))

      if (currentHoldsBonusWallet && currentBonusBalance > 0) {
        await tx
          .update(wallets)
          .set({ bonus: '0' })
          .where(eq(wallets.id, wallet.id))

        await tx.insert(ledgerEntries).values({
          tenant,
          walletId: wallet.id,
          type: 'debit',
          amount: String(currentBonusBalance),
          balanceBefore: String(currentBonusBalance),
          balanceAfter: '0',
          meta: {
            type: 'bonus_switch_debit',
            bonusAwardId: currentActiveBonus.id,
            campaignId: currentActiveBonus.campaignId,
            reason: 'Bonus switched to new bonus',
            currency: currentActiveBonus.currency || 'INR',
          } as Record<string, unknown>,
        })
        await createWalletLedgerEntry(tx, {
          tenant,
          walletId: wallet.id,
          userId,
          walletType: 'bonus',
          category: 'bonus_forfeit',
          direction: 'debit',
          amount: currentBonusBalance,
          balanceBefore: currentBonusBalance,
          balanceAfter: 0,
          description: 'Bonus switch (old bonus zeroed)',
          referenceType: 'bonus_award',
          referenceId: String(currentActiveBonus.id),
          meta: { bonusAwardId: currentActiveBonus.id },
        })
      }
    }

    const newBonusAmount = Number(newBonusWithCampaign.amount || 0)
    const switchDistributionType =
      newBonusWithCampaign.distributionTypeAward ?? newBonusWithCampaign.distributionTypeCampaign
    const isInstantCash = switchDistributionType === 'instant_cash'
    const isMainWalletCard = !isInstantCash && cardWageringWallet(newBonusWithCampaign.wageringWallet) === 'main'

    if (isMainWalletCard) {
      // A main-wallet card credits nothing on activation (bonusWageringWallet.ts): active and stamped only.
      await tx
        .update(bonusAwards)
        .set({
          status: 'active',
          activatedAt: new Date(),
          ...(newBonusWithCampaign.firstDepositRequired ? { firstDepositUnlocked: true } : {}),
        })
        .where(eq(bonusAwards.id, newBonusId))
    } else if (isInstantCash) {
      const currentCash = Number(wallet.cash || 0)
      const newCash = currentCash + newBonusAmount
      const exposure = Number(wallet.exposure ?? 0)
      const cashLedgerBefore = Math.max(0, currentCash - exposure)
      const cashLedgerAfter = Math.max(0, newCash - exposure)
      await tx
        .update(wallets)
        .set({ cash: String(newCash) })
        .where(eq(wallets.id, wallet.id))

      await tx.insert(ledgerEntries).values({
        tenant,
        walletId: wallet.id,
        type: 'credit',
        amount: String(newBonusAmount),
        balanceBefore: String(currentCash),
        balanceAfter: String(newCash),
        meta: {
          type: 'bonus_instant_cash',
          remark: 'BONUS TO CASH',
          bonusAwardId: newBonusId,
          campaignId: newBonusWithCampaign.campaignId,
          currency: newBonusWithCampaign.currency || 'INR',
        } as Record<string, unknown>,
      })
      await createWalletLedgerEntry(tx, {
        tenant,
        walletId: wallet.id,
        userId,
        walletType: 'cash',
        category: 'bonus_transfer',
        direction: 'credit',
        amount: newBonusAmount,
        balanceBefore: cashLedgerBefore,
        balanceAfter: cashLedgerAfter,
        description: 'Switch to INSTANT CASH',
        referenceType: 'bonus_award',
        referenceId: String(newBonusId),
        meta: { bonusAwardId: newBonusId, campaignId: newBonusWithCampaign.campaignId },
      })

      const { deductWhitelabelCredit } = await import('./whitelabelCreditDeduct.js')
      const currency = await getWhitelabelCurrency(tenant)
      await deductWhitelabelCredit(tx, tenant, newBonusAmount, currency, `Switch bonus to instant cash - awardId=${newBonusId} campaignId=${newBonusWithCampaign.campaignId}`, {
        userId,
      })

      const activatedAt = new Date()
      await tx
        .update(bonusAwards)
        .set({
          status: 'completed',
          completedAt: activatedAt,
          activatedAt,
          ...(newBonusWithCampaign.firstDepositRequired ? { firstDepositUnlocked: true } : {}),
        })
        .where(eq(bonusAwards.id, newBonusId))
    } else {
      const bonusBalanceAfterForfeit = currentHoldsBonusWallet && currentBonusBalance > 0 ? 0 : currentBonusBalance
      const newBonusBalance = bonusBalanceAfterForfeit + newBonusAmount

      await tx
        .update(wallets)
        .set({ bonus: String(newBonusBalance) })
        .where(eq(wallets.id, wallet.id))

      await tx.insert(ledgerEntries).values({
        tenant,
        walletId: wallet.id,
        type: 'credit',
        amount: String(newBonusAmount),
        balanceBefore: String(bonusBalanceAfterForfeit),
        balanceAfter: String(newBonusBalance),
        meta: {
          type: 'bonus',
          bonusAwardId: newBonusId,
          campaignId: newBonusWithCampaign.campaignId,
          currency: newBonusWithCampaign.currency || 'INR',
        } as Record<string, unknown>,
      })
      await createWalletLedgerEntry(tx, {
        tenant,
        walletId: wallet.id,
        userId,
        walletType: 'bonus',
        category: 'bonus_activation',
        direction: 'credit',
        amount: newBonusAmount,
        balanceBefore: bonusBalanceAfterForfeit,
        balanceAfter: newBonusBalance,
        description: 'Bonus switch (new bonus)',
        referenceType: 'bonus_award',
        referenceId: String(newBonusId),
        meta: { bonusAwardId: newBonusId, campaignId: newBonusWithCampaign.campaignId },
      })

      await tx
        .update(bonusAwards)
        .set({
          status: 'active',
          activatedAt: new Date(),
          ...(newBonusWithCampaign.firstDepositRequired ? { firstDepositUnlocked: true } : {}),
        })
        .where(eq(bonusAwards.id, newBonusId))
    }

    // Wagering 0 (bonusZeroWagering.ts): the new Roll Over card is completed and released now, in this transaction.
    if (!isInstantCash && completesOnActivation(switchDistributionType, newBonusWithCampaign.wageringReq)) {
      await releaseZeroWageringCard(tx, { userId, tenant, awardId: newBonusId })
    }

    await cancelDepositSiblingCards(tx, { awardId: newBonusId, userId, depositRef })
  })
}
