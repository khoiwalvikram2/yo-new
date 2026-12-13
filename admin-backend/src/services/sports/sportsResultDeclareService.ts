/**
 * Declares one sports market result and settles its open bets: the body of the `createSportsResult` mutation,
 * shared with the auto-result worker (sportsAutoResultsWorker.ts).
 *
 * Inside one transaction: the result row (sportsResultsRepo.createSportsResult), the settlement (every whitelabel
 * for a global result, the caller's own whitelabel otherwise) and the audit row. After the commit, best-effort:
 * bonus wagering, referral settlement and the regeneration of past-day reporting snapshots.
 *
 * Who may declare, and whether bookmaker / fancy is allowed for the sport, is the caller's business: the mutation
 * checks the director mode, the platform permission (which decides `isGlobal`) and cricket before calling here;
 * the worker applies its own settings rule.
 *
 * Every declaration takes a transaction-scoped advisory lock on the market first, so a manual declare and an
 * automatic one for the same market run one after the other: the second sees the first one's row and stops at
 * the repo's duplicate check (or at the caller's `precheck`) instead of settling the same bets twice.
 */
import { eq, or, sql } from 'drizzle-orm'
import { sportsResultsTable } from '@shared/db/schema.js'
import { db } from '@src/db/client.js'
import { recordAuditDb } from '@src/repos/audit/auditRepo.js'
import type { SportsResultContext, SportsResultCreateInput } from '@src/repos/sports/sportsResultsRepo.js'

/** A result row handed to `precheck`. */
export interface ExistingSportsResultRow {
  id: string
  marketId: string
  runnerId: string | null
  selectionName: string | null
  result: string | null
  rolledBackAt: Date | null
  idempotencyKey: string | null
}

export interface DeclareSportsResultOptions {
  /**
   * Runs inside the transaction once the market lock is held, before anything is written, with every result row
   * of the market (active and rolled back) and any row that already carries `input.idempotencyKey`. A returned
   * reason stops the declaration. The auto-result worker's rules live here (sportsAutoResultsPolicy).
   */
  precheck?: (existing: ExistingSportsResultRow[]) => string | null
}

export interface DeclareSportsResultOutcome {
  success: boolean
  message: string
  /** Set when the result row was written (or the idempotency key found an existing one). */
  resultId?: string
  betsSettled?: number
  /** Set when `precheck` stopped the declaration: its reason. */
  skippedReason?: string
}

/** The advisory lock key for one market's declaration. */
export function sportsResultMarketLockKey(marketId: string): string {
  return `sports_result:${marketId}`
}

class PrecheckRefused extends Error {
  constructor(readonly reason: string) { super(`Not declared: ${reason}`) }
}

export async function declareSportsResult(
  input: SportsResultCreateInput,
  resultCtx: SportsResultContext & { isGlobal: boolean },
  options: DeclareSportsResultOptions = {}
): Promise<DeclareSportsResultOutcome> {
  const { createSportsResult: createResult } = await import('@src/repos/sports/sportsResultsRepo.js')
  const { settleSportsBetsForResult, settleSportsBetsForResultAllWhitelabels } = await import('@src/services/sports/sportsSettlementService.js')
  const { referralIntegrationService } = await import('@src/services/referrals/referralIntegrationService.js')
  const isGlobalResult = resultCtx.isGlobal === true

  try {
    let postBonus: { userId: number; tenant: string; betAmount: number; placedAt?: Date | string; betRef?: string }[] = []
    let postReferral: { tenant: string; userId: number; netRevenue: number; currency: string; betId: string }[] = []
    let settledBetTimestamps: string[] = []
    let resultId: string | undefined
    let betsSettled = 0

    await db.transaction(async (tx: any) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${sportsResultMarketLockKey(String(input.marketId))}))`)
      if (options.precheck) {
        const existing: ExistingSportsResultRow[] = await tx.select({
          id: sportsResultsTable.id,
          marketId: sportsResultsTable.marketId,
          runnerId: sportsResultsTable.runnerId,
          selectionName: sportsResultsTable.selectionName,
          result: sportsResultsTable.result,
          rolledBackAt: sportsResultsTable.rolledBackAt,
          idempotencyKey: sportsResultsTable.idempotencyKey,
        }).from(sportsResultsTable).where(
          input.idempotencyKey
            ? or(eq(sportsResultsTable.marketId, input.marketId), eq(sportsResultsTable.idempotencyKey, input.idempotencyKey))
            : eq(sportsResultsTable.marketId, input.marketId)
        )
        const reason = options.precheck(existing)
        if (reason) throw new PrecheckRefused(reason)
      }

      const result = await createResult(input, resultCtx, tx)
      resultId = result.id
      const resultData = {
        runnerId: input.runnerId,
        selectionName: input.selectionName,
        result: input.result,
      }
      let settlementResult: { betsSettled: number; winners: number; losers: number; voids: number; totalPayout: number; errors: string[]; postBonus?: any[]; postReferral?: any[]; settledBetCreatedTimestamps?: string[] }
      if (result.isGlobal) {
        settlementResult = await settleSportsBetsForResultAllWhitelabels(
          result.id,
          input.marketId,
          input.eventId,
          input.marketType,
          resultData,
          tx
        )
      } else {
        settlementResult = await settleSportsBetsForResult(
          result.id,
          input.marketId,
          input.eventId,
          input.marketType,
          resultData,
          resultCtx.tenant,
          resultCtx.whitelabelId,
          tx
        )
      }
      betsSettled = settlementResult.betsSettled

      if (settlementResult.postBonus?.length) postBonus = settlementResult.postBonus ?? []
      if (settlementResult.postReferral?.length) postReferral = settlementResult.postReferral ?? []
      if (settlementResult.settledBetCreatedTimestamps?.length) settledBetTimestamps = settlementResult.settledBetCreatedTimestamps

      try {
        await recordAuditDb({
          tenant: resultCtx.whitelabelId as any,
          actorId: resultCtx.actorId,
          domain: 'sports',
          action: 'createSportsResult',
          resourceType: 'sports_result',
          resourceId: result.id,
          before: null,
          after: { marketId: input.marketId, marketType: input.marketType, isGlobal: result.isGlobal }
        })
      } catch {}
    })

    for (const { userId, tenant: t, betAmount, placedAt, betRef } of postBonus) {
      try {
        const { updateBonusWagering } = await import('@shared/services/bonusService.js')
        // Main (cash) wallet stakes count toward a main-wallet bonus card placed after its activation only. The
        // bet ref makes a re-declared result count the stake once (bonus_wagering_contributions).
        await updateBonusWagering(userId, t, betAmount, 'sports', undefined, 'cash', undefined, { placedAt, betRef })
      } catch (e: any) {
        // Best-effort by design: a settled bet must not be rolled back because
        // its wagering progress failed. But a silent failure leaves the player's
        // bonus stuck at its old progress with nothing anywhere recording why.
        console.error(
          `[bonusWagering] failed to record sports stake for user ${userId} (${t}), amount ${betAmount}:`,
          e?.message ?? e
        )
      }
    }
    for (const { tenant: t, userId, netRevenue, currency, betId } of postReferral) {
      try {
        await referralIntegrationService.handleBetSettlement(t, userId, netRevenue, currency as any, 'sports', betId)
      } catch (e: any) {
      }
    }

    // Regenerate snapshots for past dates whose bets were just settled
    // (today's data is always live — only past-day snapshots become stale)
    try {
      if (settledBetTimestamps.length > 0) {
        const { DateTime } = await import('luxon')
        const { getWhitelabelTimezone } = await import('@src/shared/whitelabelConfig.js')
        const tz = await getWhitelabelTimezone(resultCtx.tenant).catch(() => 'Asia/Kolkata')
        const todayStr = DateTime.now().setZone(tz).toFormat('yyyy-MM-dd')

        const pastDateSet = new Set<string>()
        for (const iso of settledBetTimestamps) {
          const dateStr = DateTime.fromISO(iso).setZone(tz).toFormat('yyyy-MM-dd')
          if (dateStr < todayStr) pastDateSet.add(dateStr)
        }

        if (pastDateSet.size > 0) {
          const { regenerateSnapshotsForDateAfterRollback } = await import('@/services/reportingSnapshotService.js')

          let whitelabels: { id: string }[] | undefined
          if (isGlobalResult) {
            const { listWhitelabelsDb } = await import('@src/repos/common/whitelabelRepo.js')
            whitelabels = await listWhitelabelsDb()
          }

          for (const dateStr of pastDateSet) {
            const affectedDate = new Date(dateStr + 'T00:00:00Z')
            if (whitelabels) {
              for (const wl of whitelabels) {
                await regenerateSnapshotsForDateAfterRollback(wl.id, wl.id, affectedDate, 'sports').catch(() => {})
              }
            } else {
              await regenerateSnapshotsForDateAfterRollback(resultCtx.tenant, resultCtx.whitelabelId, affectedDate, 'sports').catch(() => {})
            }
          }
        }
      }
    } catch (_snapshotErr) {
      // Non-critical: result was declared successfully, snapshot regen is best-effort
    }

    return {
      success: true,
      message: 'Sports result created successfully',
      resultId,
      betsSettled,
    }
  } catch (error: any) {
    return {
      success: false,
      message: error.message || 'Failed to create sports result',
      ...(error instanceof PrecheckRefused ? { skippedReason: error.reason } : {}),
    }
  }
}
