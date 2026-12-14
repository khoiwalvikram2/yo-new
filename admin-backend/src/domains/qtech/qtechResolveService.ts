import { and, asc, eq, sql } from 'drizzle-orm'
import { recordAudit } from '@shared/audit/recordAudit.js'
import { QTECH_ADMIN_RESOLUTION_KEY, ADMIN_SETTLE_PREFIX, ADMIN_VOID_PREFIX } from '@shared/casino/qtechAdminResolve.js'
import { QTECH_PROVIDER_KEY } from '@shared/casino/qtechCatalogue.js'
import { casinoApiProviders, casinoBets, ledgerEntries, users, wallets } from '@shared/db/schema.js'
import { updateBonusWagering } from '@shared/services/bonusService.js'
import { casinoBetRef, roundPlacedAt } from '@shared/services/bonusWageringContributions.js'
import { isCreditPlayer } from '@shared/services/credit/isCreditPlayer.js'
import { createWalletLedgerEntry } from '@shared/services/walletLedgerService.js'
import { db } from '@src/db/client.js'
import { getStartOfDayForDate } from '@src/shared/dateUtils.js'
import { getWhitelabelTimezone } from '@src/shared/whitelabelConfig.js'
import {
  planQtechSettle,
  planQtechVoid,
  qtechResolveBlock,
  type OpenQtechBet,
} from './qtechResolvePlan.js'

/**
 * A Super Admin closes a QTech round that QT left open (owner 2026-12-14): settle it with the round's
 * total payout, or void it and refund the stakes. The money moves exactly as the player-site QTech
 * wallet moves it when QT's completing deposit or its rollback arrives, in one transaction:
 *
 *  1. the round's advisory lock, the same key the player-site wallet takes, so a QT callback for the
 *     round and this action run one after the other, never together;
 *  2. the round's open bets, row-locked; the wallet row, locked;
 *  3. the bets, the cash, ledger_entries + wallet_ledger, bonus wagering (settle) and an audit row.
 *
 * The bets carry ADMINSETTLE- / ADMINVOID- markers and metadata.qtAdminResolution. The player-site
 * wallet reads them: money QT sends later for this round is not paid, and the admins are alerted.
 *
 * Cash-wallet rounds only (credit players play from cash too). Bonus rounds pay through the bonus
 * rules (instant-OTP, late-card forfeits), which this does not reproduce, so they are refused.
 */

export type QtechResolveAction = 'SETTLE' | 'VOID'

/** Rounds younger than this are left to QT (the stuck-round alert's own threshold). */
export function qtechResolveMinAgeMinutes(): number {
  const raw = Number(process.env.CASINO_STUCK_ROUND_MINUTES)
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 30
}

type Tx = typeof db
type BetRow = typeof casinoBets.$inferSelect

export interface QtechAdminResolution {
  action: QtechResolveAction
  payout: number | null
  credit: number | null
  reason: string
  actorId: string
  at: string
}

export interface QtechGwRound {
  roundId: string
  currency: string | null
  openBets: Array<{ id: string; stake: number; interimPaid: number; walletType: string; placedAt: string }>
  totalStake: number
  interimPaid: number
  closedBets: number
  block: string | null
  adminResolution: QtechAdminResolution | null
}

export interface ResolveQtechRoundInput {
  userId: number
  tenant: string
  roundId: string
  action: QtechResolveAction
  payout?: number | null
  reason: string
  actorId: string
  now?: Date
  minAgeMinutes?: number
}

export interface ResolveQtechRoundResult {
  roundId: string
  action: QtechResolveAction
  status: 'won' | 'lost' | 'void'
  betCount: number
  /** Cash put into the wallet by this action (payout less interim deposits, or the refunded stakes). */
  credited: number
  /** The player's result for the round (settle), or 0 (void). */
  net: number
  /** Work for after the commit (runQtechResolveFollowUps). */
  followUps: {
    tenant: string
    whitelabelId: string
    userId: number
    currency: string
    placedAt: Date
    referral: Array<{ betId: string; netRevenue: number }>
  }
}

const money = (n: number): number => Math.round(n * 100) / 100

function interimOf(bet: Pick<BetRow, 'metadata'>): number {
  const meta = (bet.metadata ?? null) as Record<string, unknown> | null
  const n = Number(meta?.qtInterimPayout ?? 0)
  return Number.isFinite(n) ? n : 0
}

function toOpen(bet: BetRow): OpenQtechBet {
  return {
    id: bet.id,
    stake: money(Number(bet.stake ?? 0)),
    interimPaid: money(interimOf(bet)),
    walletType: String(bet.walletType ?? 'cash'),
    createdAt: new Date(bet.createdAt),
  }
}

function resolutionOf(bets: BetRow[]): QtechAdminResolution | null {
  for (const bet of bets) {
    const meta = (bet.metadata ?? null) as Record<string, unknown> | null
    const found = meta?.[QTECH_ADMIN_RESOLUTION_KEY] as QtechAdminResolution | undefined
    if (found && typeof found === 'object') return found
  }
  return null
}

async function qtechProviderId(executor: Tx): Promise<number | null> {
  const [row] = await executor.select({ id: casinoApiProviders.id }).from(casinoApiProviders).where(eq(casinoApiProviders.key, QTECH_PROVIDER_KEY)).limit(1)
  return row?.id ?? null
}

async function roundBets(executor: Tx, userId: number, tenant: string, roundId: string, lock: boolean): Promise<BetRow[]> {
  const providerId = await qtechProviderId(executor)
  if (providerId == null) return []
  const query = executor
    .select()
    .from(casinoBets)
    .where(and(
      eq(casinoBets.userId, userId),
      eq(casinoBets.tenant, tenant),
      eq(casinoBets.providerId, providerId),
      eq(casinoBets.gameRoundId, roundId),
    ))
    .orderBy(asc(casinoBets.createdAt), asc(casinoBets.id))
  return lock ? query.for('update') : query
}

/** GW's side of a QTech round: its open bets and why it cannot be resolved now. Read-only. */
export async function loadQtechGwRound(userId: number, tenant: string, roundId: string, now = new Date(), minAgeMinutes = qtechResolveMinAgeMinutes()): Promise<QtechGwRound> {
  const bets = await roundBets(db, userId, tenant, roundId, false)
  const open = bets.filter((b) => b.status === 'active')
  const openBets = open.map(toOpen)
  return {
    roundId,
    currency: bets[0]?.currency ?? null,
    openBets: openBets.map((b) => ({ id: b.id, stake: b.stake, interimPaid: b.interimPaid, walletType: b.walletType, placedAt: b.createdAt.toISOString() })),
    totalStake: money(openBets.reduce((s, b) => s + b.stake, 0)),
    interimPaid: money(openBets.reduce((s, b) => s + b.interimPaid, 0)),
    closedBets: bets.length - open.length,
    block: bets.length === 0 ? 'GW holds no bet of this round for this player.' : qtechResolveBlock(openBets, now, minAgeMinutes),
    adminResolution: resolutionOf(bets),
  }
}

/** Lock the wallet row and credit cash, with its ledger_entries and wallet_ledger rows (creditWalletForCasino's shape). */
async function creditCash(
  tx: Tx,
  args: { userId: number; tenant: string; amount: number; meta: Record<string, unknown>; category: 'casino_win' | 'casino_rollback' },
): Promise<void> {
  if (!(args.amount > 0)) return
  await tx.execute(sql`SELECT id FROM wallets WHERE user_id = ${args.userId} AND tenant = ${args.tenant} FOR UPDATE`)
  const [wallet] = await tx.select().from(wallets).where(and(eq(wallets.userId, args.userId), eq(wallets.tenant, args.tenant))).limit(1)
  if (!wallet) throw new Error('The player has no wallet')
  const before = money(Number(wallet.cash ?? 0))
  const after = money(before + args.amount)
  // wallet_ledger tracks spendable cash (cash less sports exposure), as every casino credit does.
  const ledgerBefore = Math.max(0, money(before - Number(wallet.exposure ?? 0)))
  const ledgerAfter = money(ledgerBefore + args.amount)
  await tx.update(wallets).set({ cash: String(after) }).where(eq(wallets.id, wallet.id))
  await tx.insert(ledgerEntries).values({
    tenant: args.tenant,
    walletId: wallet.id,
    type: 'credit',
    amount: String(args.amount),
    balanceBefore: String(before),
    balanceAfter: String(after),
    meta: args.meta,
  })
  await createWalletLedgerEntry(tx, {
    tenant: args.tenant,
    walletId: wallet.id,
    userId: args.userId,
    walletType: 'cash',
    category: args.category,
    direction: 'credit',
    amount: args.amount,
    balanceBefore: ledgerBefore,
    balanceAfter: ledgerAfter,
    description: args.category === 'casino_rollback' ? 'Casino rollback' : 'Casino win',
    referenceType: args.category,
    referenceId: typeof args.meta.transactionId === 'string' ? args.meta.transactionId : undefined,
    meta: args.meta,
  })
}

function withResolution(resolution: QtechAdminResolution) {
  return sql`jsonb_set(COALESCE(${casinoBets.metadata}, '{}'::jsonb), ${`{${QTECH_ADMIN_RESOLUTION_KEY}}`}::text[], ${JSON.stringify(resolution)}::jsonb)`
}

export async function resolveQtechRound(input: ResolveQtechRoundInput): Promise<ResolveQtechRoundResult> {
  const now = input.now ?? new Date()
  const reason = input.reason.trim()
  if (reason.length < 3) throw new Error('Write the reason for this action (at least 3 characters).')

  return db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as Tx
    // The player-site wallet's round key (qtechCasinoRepo.lockQtechKey 'round:<userId>:<roundId>').
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`qtech:round:${input.userId}:${input.roundId}`}, 0))`)

    const bets = (await roundBets(tx, input.userId, input.tenant, input.roundId, true)).filter((b) => b.status === 'active')
    const open = bets.map(toOpen)
    const block = qtechResolveBlock(open, now, input.minAgeMinutes ?? qtechResolveMinAgeMinutes())
    if (block) throw new Error(block)

    const [user] = await tx.select({ playerType: users.playerType }).from(users).where(and(eq(users.id, input.userId), eq(users.tenant, input.tenant))).limit(1)
    if (!user) throw new Error('Player not found')
    const creditPlayer = isCreditPlayer(user.playerType)
    const first = bets[0]
    const currency = first.currency ?? 'INR'
    const followUpBase = { tenant: input.tenant, whitelabelId: first.whitelabelId, userId: input.userId, currency, placedAt: roundPlacedAt(bets) ?? new Date(first.createdAt) }

    if (input.action === 'SETTLE') {
      const plan = planQtechSettle(open, Number(input.payout ?? Number.NaN))
      if (!plan.ok) throw new Error(plan.reason)
      const resolution: QtechAdminResolution = { action: 'SETTLE', payout: plan.payout, credit: plan.credit, reason, actorId: input.actorId, at: now.toISOString() }
      for (const part of plan.parts) {
        const updated = await tx
          .update(casinoBets)
          .set({
            status: plan.status,
            payout: String(part.payout),
            winAmount: String(part.payout),
            netAmount: String(part.net),
            resultTransactionId: `${ADMIN_SETTLE_PREFIX}${part.betId}`,
            settledAt: now,
            updatedAt: now,
            metadata: withResolution(resolution),
          })
          .where(and(eq(casinoBets.id, part.betId), eq(casinoBets.status, 'active')))
          .returning({ id: casinoBets.id })
        if (updated.length === 0) throw new Error('The round changed while it was being settled. Open it again.')
      }
      const marker = `${ADMIN_SETTLE_PREFIX}${first.id}`
      await creditCash(tx, {
        userId: input.userId,
        tenant: input.tenant,
        amount: plan.credit,
        category: 'casino_win',
        meta: { type: 'casino_win', transactionId: marker, roundId: input.roundId, adminSettle: true, provider: QTECH_PROVIDER_KEY, payout: plan.payout, interimPaid: plan.interimPaid, reason, actorId: input.actorId },
      })
      // As QT's completing deposit: the round's stake counts toward wagering once, when it settles.
      if (!creditPlayer && plan.totalStake > 0) {
        await updateBonusWagering(input.userId, input.tenant, plan.totalStake, 'casino', first.gameId != null ? String(first.gameId) : undefined, 'cash', tx, {
          placedAt: followUpBase.placedAt,
          betRef: casinoBetRef('qtech', first.id),
        })
      }
      await recordAudit(tx, {
        tenant: input.tenant,
        actorId: input.actorId,
        domain: 'casino',
        action: 'qtech_round_settle_manual',
        resourceType: 'casino_bet',
        resourceId: first.id,
        before: { roundId: input.roundId, userId: input.userId, status: 'active', bets: open.map((b) => ({ id: b.id, stake: b.stake, interimPaid: b.interimPaid })) },
        after: { roundId: input.roundId, status: plan.status, payout: plan.payout, credited: plan.credit, net: plan.net, parts: plan.parts, reason },
      })
      return {
        roundId: input.roundId,
        action: 'SETTLE',
        status: plan.status,
        betCount: plan.parts.length,
        credited: plan.credit,
        net: plan.net,
        followUps: { ...followUpBase, referral: !creditPlayer && plan.net < 0 ? plan.parts.map((p) => ({ betId: p.betId, netRevenue: p.net })) : [] },
      }
    }

    const plan = planQtechVoid(open)
    if (!plan.ok) throw new Error(plan.reason)
    const resolution: QtechAdminResolution = { action: 'VOID', payout: null, credit: plan.refund, reason, actorId: input.actorId, at: now.toISOString() }
    for (const bet of bets) {
      const updated = await tx
        .update(casinoBets)
        .set({
          status: 'void',
          rollbackTransactionId: `${ADMIN_VOID_PREFIX}${bet.id}`,
          settledAt: now,
          updatedAt: now,
          excludeFromAdminRunning: false,
          metadata: withResolution(resolution),
        })
        .where(and(eq(casinoBets.id, bet.id), eq(casinoBets.status, 'active')))
        .returning({ id: casinoBets.id })
      if (updated.length === 0) throw new Error('The round changed while it was being voided. Open it again.')
      const stake = money(Number(bet.stake ?? 0))
      // One refund row per bet, named by the bet's own transaction id as the QT rollback names it.
      await creditCash(tx, {
        userId: input.userId,
        tenant: input.tenant,
        amount: stake,
        category: 'casino_rollback',
        meta: { type: 'casino_rollback', transactionId: bet.transactionId ?? `${ADMIN_VOID_PREFIX}${bet.id}`, roundId: input.roundId, adminVoid: true, betId: bet.id, provider: QTECH_PROVIDER_KEY, reason, actorId: input.actorId },
      })
    }
    await recordAudit(tx, {
      tenant: input.tenant,
      actorId: input.actorId,
      domain: 'casino',
      action: 'qtech_round_void_manual',
      resourceType: 'casino_bet',
      resourceId: first.id,
      before: { roundId: input.roundId, userId: input.userId, status: 'active', bets: open.map((b) => ({ id: b.id, stake: b.stake })) },
      after: { roundId: input.roundId, status: 'void', refunded: plan.refund, reason },
    })
    return {
      roundId: input.roundId,
      action: 'VOID',
      status: 'void',
      betCount: plan.refunds.length,
      credited: plan.refund,
      net: 0,
      followUps: { ...followUpBase, referral: [] },
    }
  })
}

/**
 * After the commit, best effort: the referral share of a lost round (as the player-site wallet asks
 * for it), and the reports of the day the round was placed when that day is over (snapshots are
 * built per day from settled bets). A failure here is logged; the settlement itself stands.
 */
export async function runQtechResolveFollowUps(result: ResolveQtechRoundResult): Promise<void> {
  const f = result.followUps
  if (f.referral.length > 0) {
    try {
      const { referralIntegrationService } = await import('@src/services/referrals/referralIntegrationService.js')
      for (const item of f.referral) {
        await referralIntegrationService.handleBetSettlement(f.tenant, f.userId, item.netRevenue, f.currency as any, 'casino', item.betId)
      }
    } catch (err) {
      console.error('[qtech-resolve] referral settlement failed:', err instanceof Error ? err.message : String(err))
    }
  }
  try {
    const tz = await getWhitelabelTimezone(f.tenant)
    const placedDay = getStartOfDayForDate(f.placedAt, tz)
    if (placedDay.getTime() < getStartOfDayForDate(new Date(), tz).getTime()) {
      const { regenerateSnapshotsForDateAfterRollback } = await import('@src/services/reportingSnapshotService.js')
      await regenerateSnapshotsForDateAfterRollback(f.tenant, f.whitelabelId, f.placedAt, 'casino', f.currency)
    }
  } catch (err) {
    console.error('[qtech-resolve] report snapshot rebuild failed:', err instanceof Error ? err.message : String(err))
  }
}
