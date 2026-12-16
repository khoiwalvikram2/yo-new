import { and, desc, eq, gte, sql } from 'drizzle-orm'
import { loadPlayerDomains } from '@shared/access/playerDomains.js'
import { bonusAwards, bonusCampaigns, casinoBets, notifications, sportsBets, users, whitelabels } from '@shared/db/schema.js'
import { isAdminResolvedQtechBet } from '@shared/casino/qtechAdminResolve.js'
import { isCreditPlayer } from '@shared/services/credit/isCreditPlayer.js'
import { createWalletLedgerEntry } from '@shared/services/walletLedgerService.js'
import { updateBonusWagering } from '@shared/services/bonusService.js'
import { casinoBetRef, reverseBonusWagering, roundPlacedAt } from '@shared/services/bonusWageringContributions.js'
import { db } from '../../db/client.js'
import { createCasinoBet, findBetsByTransactionIdAnyStatus, updateBetResult } from '../../repos/casinoBetsRepo.js'
import type { CasinoBetRow } from '../../repos/casinoBetsRepo.js'
import { getCasinoBetSettings, getCasinoGameByExternalIdAndProviderKey } from '../../repos/casinoGameRepo.js'
import {
  creditReferralBalanceForCasino,
  creditWalletForCasino,
  creditCasinoPayout,
  debitWalletForCasino,
  type CasinoWalletType,
} from '../../repos/casinoWalletRepo.js'
import {
  QTECH_PROVIDER_KEY,
  addQtechInterimPayout,
  claimQtechReceipt,
  findQtechBetByTransactionId,
  findQtechRoundBets,
  getQtechSession,
  lockQtechKey,
  qtechInterimPayout,
  voidQtechBet,
} from '../../repos/qtechCasinoRepo.js'
import { getActiveCasinoBonusAwardId, getPlayerLimitsForUser } from '../../repos/userAppRepo.js'
import { ensureWalletWithExecutor, getWalletByUserIdWithExecutor } from '../../repos/userRepo.js'
import { getStartOfDay, getStartOfWeek } from '../../shared/dateUtils.js'
import { getWhitelabelCurrency, getWhitelabelTimezone } from '../../shared/whitelabelConfig.js'
import { checkPlayerAgentBettingGate } from '../userApp/services/agentBettingGate.js'
import { casinoWalletTypeFor } from './casinoCreditPlayer.js'
import { checkCasinoGameAccess, type CasinoGameAccessRefusal } from './casinoGameAccess.js'
import type { QtechRewardsBody, QtechRollbackBody, QtechTransactionBody } from './qtechCallbackSchemas.js'

/**
 * QTech (QT Platform) seamless wallet: the operator side of the QT Common Wallet API v2.50.
 *
 * Money rules are GW's, the same as the GMAG provider's:
 *  - a credit player's (AGENT_CREDIT / WHITELABEL_CREDIT) chips are wallet cash, so every stake,
 *    win and refund of theirs moves cash, with no bonus wagering and no referral loss-share;
 *  - wins on a referral-bonus wallet pay only the profit, into referral balance; wins on an
 *    instant-OTP bonus pay only the profit, into cash;
 *  - new stakes and verify-session apply the account, domain, agent-branch and per-game gates;
 *    deposits, rollbacks, rewards and balance reads do not, so rounds already open still settle
 *    for a player who has since been blocked or hidden.
 *
 * Every money move of one callback happens inside one db.transaction through the wallet repo,
 * which holds the wallet row lock. Callbacks of one transaction id and of one round are
 * serialised with advisory locks taken before any wallet lock.
 */

export { QTECH_PROVIDER_KEY }
const LOG_PREFIX = '[QtechCasino]'

export type QtechErrorCode =
  | 'LOGIN_FAILED'
  | 'INVALID_TOKEN'
  | 'ACCOUNT_BLOCKED'
  | 'INSUFFICIENT_FUNDS'
  | 'REQUEST_DECLINED'
  | 'LIMIT_EXCEEDED'
  | 'UNKNOWN_ERROR'

const STATUS_FOR: Record<QtechErrorCode, number> = {
  LOGIN_FAILED: 401,
  INVALID_TOKEN: 400,
  ACCOUNT_BLOCKED: 403,
  INSUFFICIENT_FUNDS: 400,
  REQUEST_DECLINED: 400,
  LIMIT_EXCEEDED: 400,
  UNKNOWN_ERROR: 500,
}

export interface QtechErrorResponse {
  statusCode: number
  body: { code: QtechErrorCode; message: string }
}

export interface QtechSuccessResponse {
  statusCode: number
  body: { balance: number; currency: string; referenceId?: string }
}

export type QtechResponse = QtechErrorResponse | QtechSuccessResponse

export function qtechError(code: QtechErrorCode, message: string): QtechErrorResponse {
  return { statusCode: STATUS_FOR[code], body: { code, message } }
}

export function isQtechError(response: QtechResponse): response is QtechErrorResponse {
  return 'code' in response.body
}

function ok(statusCode: number, balance: number, currency: string, referenceId?: string): QtechSuccessResponse {
  return { statusCode, body: { balance, currency, ...(referenceId != null ? { referenceId: String(referenceId) } : {}) } }
}

/** A decline raised after a write: thrown so the whole callback transaction rolls back. */
class QtechDecline extends Error {
  constructor(readonly response: QtechErrorResponse) {
    super(response.body.message)
  }
}

function decline(code: QtechErrorCode, message: string): never {
  throw new QtechDecline(qtechError(code, message))
}

type Tx = typeof db

/**
 * One callback, one transaction. `afterCommit` work (the referral settlement hooks, which call
 * admin-backend over HTTP and read the settled bet) runs only once the transaction committed.
 */
async function runQtechTransaction(fn: (tx: Tx, afterCommit: Array<() => Promise<void>>) => Promise<QtechResponse>): Promise<QtechResponse> {
  const afterCommit: Array<() => Promise<void>> = []
  let response: QtechResponse
  try {
    response = await db.transaction(async (tx) => fn(tx as unknown as Tx, afterCommit))
  } catch (err) {
    if (err instanceof QtechDecline) return err.response
    throw err
  }
  for (const job of afterCommit) {
    setImmediate(() => {
      job().catch(() => {})
    })
  }
  return response
}

function money(n: number): number {
  return Number(n.toFixed(2))
}

/**
 * Split an amount across n bets so the parts add up to exactly the amount: worked in integer
 * paise, the remainder handed out a paisa at a time (0.10 over three bets is 0.04/0.03/0.03).
 */
export function splitAmount(total: number, n: number): number[] {
  if (n <= 0) return []
  const totalPaise = Math.round(total * 100)
  const sign = totalPaise < 0 ? -1 : 1
  const abs = Math.abs(totalPaise)
  const base = Math.floor(abs / n)
  let remainder = abs - base * n
  return Array.from({ length: n }, () => {
    const extra = remainder > 0 ? 1 : 0
    if (remainder > 0) remainder -= 1
    return (sign * (base + extra)) / 100
  })
}

/** QT's playerId is our users.id as a string. */
export function parseQtechPlayerId(playerId: string): number | null {
  if (!/^\d{1,10}$/.test(playerId)) return null
  const n = Number(playerId)
  return Number.isSafeInteger(n) && n > 0 && n <= 2147483647 ? n : null
}

/**
 * The per-game rules in QT's codes. The day's win cap and "betting off" are game limits ("No bets
 * allowed", LIMIT_EXCEEDED); premium-only and VIP-tier games refuse the player (ACCOUNT_BLOCKED).
 */
export function qtechGameAccessCode(refusal: CasinoGameAccessRefusal): QtechErrorCode {
  return refusal.reason === 'max_win_reached' || refusal.reason === 'bet_disabled' ? 'LIMIT_EXCEEDED' : 'ACCOUNT_BLOCKED'
}

function walletBalance(
  wallet: { cash?: string | null; bonus?: string | null; referralBonus?: string | null; exposure?: string | null },
  walletType: CasinoWalletType
): number {
  if (walletType === 'referralBonus') return Number(wallet.referralBonus ?? 0)
  if (walletType === 'bonus') return Number(wallet.bonus ?? 0)
  return Number(wallet.cash ?? 0) - Number(wallet.exposure ?? 0)
}

async function readBalance(tx: Tx, userId: number, tenant: string, currency: string, walletType: CasinoWalletType): Promise<number> {
  const wallet = await ensureWalletWithExecutor(tx, userId, tenant, currency)
  return money(walletBalance(wallet, walletType))
}

function currencyMismatch(bodyCurrency: string, tenantCurrency: string): boolean {
  return String(bodyCurrency).trim().toUpperCase() !== String(tenantCurrency).trim().toUpperCase()
}

type QtechUser = { id: number; tenant: string; status: string; casinoBetAllowed: boolean; playerType: string | null }

async function loadUser(tx: Tx, userId: number, tenant?: string): Promise<QtechUser | null> {
  const [row] = await tx
    .select({ id: users.id, tenant: users.tenant, status: users.status, casinoBetAllowed: users.casinoBetAllowed, playerType: users.playerType })
    .from(users)
    .where(tenant != null ? and(eq(users.id, userId), eq(users.tenant, tenant)) : eq(users.id, userId))
    .limit(1)
  return (row as QtechUser | undefined) ?? null
}

/**
 * The player of a call whose wallet session is optional (balance, deposit, rollback): the
 * session when QT sent one we know (expired or not, for its wallet type), else the playerId.
 */
async function resolvePlayer(
  tx: Tx,
  playerId: string,
  walletSession: string | undefined
): Promise<{ user: QtechUser; sessionWalletType: string | null }> {
  if (walletSession) {
    const found = await getQtechSession(walletSession, tx)
    if (found) {
      if (String(found.session.userId) !== playerId) decline('REQUEST_DECLINED', 'The wallet session does not belong to this player')
      const user = await loadUser(tx, found.session.userId, found.session.tenant)
      if (!user) decline('REQUEST_DECLINED', 'Unknown player')
      return { user, sessionWalletType: found.session.walletType }
    }
  }
  const userId = parseQtechPlayerId(playerId)
  const user = userId != null ? await loadUser(tx, userId) : null
  if (!user) decline('REQUEST_DECLINED', 'Unknown player')
  return { user, sessionWalletType: null }
}

/**
 * The gates on anything that starts play: the account (status, casino betting switch), the
 * player's domains (site switch, visibility, responsible-gaming block, maintenance) and the agent
 * branch. Null admits the player.
 */
async function newStakeRefusal(tx: Tx, user: QtechUser): Promise<QtechErrorResponse | null> {
  if (user.status !== 'active' || !user.casinoBetAllowed) {
    return qtechError('ACCOUNT_BLOCKED', 'The player account is blocked')
  }
  const domain = (await loadPlayerDomains(tx, user.tenant, user.id)).casino
  if (!domain.canBet) return qtechError('ACCOUNT_BLOCKED', domain.message || 'Casino betting is unavailable')
  const agentGate = await checkPlayerAgentBettingGate(tx, { userId: user.id, tenant: user.tenant }, 'casino')
  if (!agentGate.ok) return qtechError('ACCOUNT_BLOCKED', agentGate.message)
  return null
}

/** The bonus award's campaign when it is an instant-OTP one (profit-only payouts to cash). Also used by PGA. */
export async function instantOtpCampaign(tx: Tx, tenant: string, bonusAwardId: number | null): Promise<{ campaignId: number } | null> {
  if (bonusAwardId == null) return null
  const [row] = await tx
    .select({ distributionType: bonusCampaigns.distributionType, campaignId: bonusAwards.campaignId })
    .from(bonusAwards)
    .innerJoin(bonusCampaigns, eq(bonusCampaigns.id, bonusAwards.campaignId))
    .where(and(eq(bonusAwards.id, bonusAwardId), eq(bonusCampaigns.tenant, tenant)))
    .limit(1)
  return row?.distributionType === 'instant_otp' ? { campaignId: row.campaignId } : null
}

function queueReferralSettlement(
  afterCommit: Array<() => Promise<void>>,
  args: { tenant: string; userId: number; currency: string; items: Array<{ betId: string; netRevenue: number }> }
): void {
  afterCommit.push(async () => {
    const { triggerReferralBetSettlement } = await import('../../services/referralBetSettlementTrigger.js')
    for (const item of args.items) {
      try {
        await triggerReferralBetSettlement({
          tenant: args.tenant,
          userId: args.userId,
          netRevenue: item.netRevenue,
          currency: args.currency,
          domain: 'casino',
          betId: item.betId,
        })
      } catch {}
    }
  })
}

const LATE_MONEY_ALERT = 'qtech_money_after_admin_resolve'

/**
 * Owner 2026-12-14: a round a Super Admin settled or voided by hand is closed for QT's money. A
 * deposit or rollback QT sends for it afterwards is acknowledged but moves nothing, and the admins
 * get one alert per QT transaction so they can decide by hand. Written after the commit, best effort:
 * a failed alert never fails QT's callback.
 */
function queueLateMoneyAlert(
  afterCommit: Array<() => Promise<void>>,
  args: { tenant: string; userId: number; roundId: string; txnId: string; operation: 'deposit' | 'rollback'; amount: number; currency: string; betIds: string[] }
): void {
  afterCommit.push(async () => {
    try {
      const alertKey = `${LATE_MONEY_ALERT}:${args.operation}:${args.txnId}`
      const [seen] = await db
        .select({ id: notifications.id })
        .from(notifications)
        .where(and(eq(notifications.tenant, args.tenant), sql`${notifications.metadata}->>'alertKey' = ${alertKey}`))
        .limit(1)
      if (seen) return
      // whitelabel_id is a foreign key; without it whitelabel admins do not see the alert.
      const [whitelabel] = await db.select({ id: whitelabels.id }).from(whitelabels).where(eq(whitelabels.id, args.tenant)).limit(1)
      const amount = args.amount.toFixed(2)
      await db.insert(notifications).values({
        tenant: args.tenant,
        whitelabelId: whitelabel ? args.tenant : null,
        userId: args.userId,
        type: 'SYSTEM',
        category: 'general',
        title: args.operation === 'deposit' ? 'QTech sent a win for a round settled by hand' : 'QTech rolled back a bet settled by hand',
        message: args.operation === 'deposit'
          ? `QTech sent a deposit of ${amount} ${args.currency} for round ${args.roundId} (player ${args.userId}) after an admin had settled or voided that round. It was NOT paid. Compare QTech's round with what was booked and adjust the wallet by hand if needed.`
          : `QTech rolled back a ${amount} ${args.currency} bet of round ${args.roundId} (player ${args.userId}) after an admin had settled that round. Nothing was refunded. Compare QTech's round with what was booked and adjust the wallet by hand if needed.`,
        actionUrl: `/players/profile/${args.userId}`,
        metadata: {
          alertKey,
          alertKind: LATE_MONEY_ALERT,
          severity: 'critical',
          operation: args.operation,
          roundId: args.roundId,
          txnId: args.txnId,
          amount: Number(amount),
          currency: args.currency,
          betIds: args.betIds,
        },
      })
    } catch (err) {
      console.error(`${LOG_PREFIX} late-money alert failed`, { roundId: args.roundId, txnId: args.txnId, error: err instanceof Error ? err.message : String(err) })
    }
  })
}

function queueReferralReversal(afterCommit: Array<() => Promise<void>>, args: { tenant: string; userId: number; betId: string }): void {
  afterCommit.push(async () => {
    const { triggerReferralBetSettlementReversal } = await import('../../services/referralBetSettlementTrigger.js')
    try {
      await triggerReferralBetSettlementReversal({ tenant: args.tenant, userId: args.userId, betId: args.betId, domain: 'casino' })
    } catch {}
  })
}

/**
 * Stake limits, as GMAG applies them: max bet, daily / weekly totals (casino and sports together),
 * the exposure cap and the cooldown. The cooldown runs between rounds: QT sends several
 * withdrawals for one round back to back (manual 2.5, examples 3 and 8), so bets of this round
 * do not start it. Returns the refusal message, or null. Also used by PGA.
 */
export async function stakeLimitRefusal(
  tx: Tx,
  args: { userId: number; tenant: string; amount: number; roundId: string; exposure: number }
): Promise<string | null> {
  const { userId, tenant, amount, roundId } = args
  const limits = await getPlayerLimitsForUser(userId, tenant)
  if (!limits) return null
  if (limits.maxBetCasino != null && amount > limits.maxBetCasino) return 'Bet limit exceeded'

  const stakedSince = async (since: Date): Promise<number> => {
    const [casino] = await tx
      .select({ total: sql<string>`COALESCE(SUM(${casinoBets.stake}::numeric), 0)` })
      .from(casinoBets)
      .where(and(eq(casinoBets.userId, userId), eq(casinoBets.tenant, tenant), gte(casinoBets.createdAt, since)))
    const [sports] = await tx
      .select({ total: sql<string>`COALESCE(SUM(${sportsBets.stake}::numeric), 0)` })
      .from(sportsBets)
      .where(and(eq(sportsBets.userId, userId), eq(sportsBets.tenant, tenant), gte(sportsBets.createdAt, since)))
    return Number(casino?.total ?? 0) + Number(sports?.total ?? 0)
  }
  if (limits.dailyStakeLimit != null) {
    const start = getStartOfDay(await getWhitelabelTimezone(tenant))
    if ((await stakedSince(start)) + amount > limits.dailyStakeLimit) return 'Daily stake limit exceeded'
  }
  if (limits.weeklyStakeLimit != null) {
    const start = getStartOfWeek(await getWhitelabelTimezone(tenant))
    if ((await stakedSince(start)) + amount > limits.weeklyStakeLimit) return 'Weekly stake limit exceeded'
  }
  if (limits.exposureCapOverride != null && args.exposure + amount > limits.exposureCapOverride) {
    return 'Exposure cap exceeded'
  }
  if (limits.cooldownSeconds != null && limits.cooldownSeconds > 0) {
    const [lastCasino] = await tx
      .select({ createdAt: casinoBets.createdAt })
      .from(casinoBets)
      .where(and(
        eq(casinoBets.userId, userId),
        eq(casinoBets.tenant, tenant),
        sql`${casinoBets.gameRoundId} IS DISTINCT FROM ${roundId}`,
      ))
      .orderBy(desc(casinoBets.createdAt))
      .limit(1)
    const [lastSports] = await tx
      .select({ createdAt: sportsBets.createdAt })
      .from(sportsBets)
      .where(and(eq(sportsBets.userId, userId), eq(sportsBets.tenant, tenant)))
      .orderBy(desc(sportsBets.createdAt))
      .limit(1)
    const last = Math.max(
      lastCasino?.createdAt ? new Date(lastCasino.createdAt).getTime() : 0,
      lastSports?.createdAt ? new Date(lastSports.createdAt).getTime() : 0
    )
    if (last > 0 && Date.now() - last < limits.cooldownSeconds * 1000) return 'Cooldown active'
  }
  return null
}

/**
 * Pay one deposit, the way GMAG pays a win: a referral-bonus round pays its profit into referral
 * balance, an instant-OTP bonus round pays its profit into cash (out of the whitelabel's credit),
 * anything else pays the whole amount into the wallet the round was staked from.
 * `profit` is the profit this deposit adds to the round (cumulative across interim deposits).
 */
async function payQtechWin(
  tx: Tx,
  args: {
    userId: number
    tenant: string
    walletType: CasinoWalletType
    amount: number
    profit: number
    bonusAwardId: number | null
    txnId: string
    roundId: string
    betId: string
    /** When the round was placed (its first stake), for the late-bonus-money rule. */
    placedAt: Date | string | null
  }
): Promise<{ instantOtp: boolean }> {
  const { userId, tenant, walletType, amount, profit, txnId, roundId } = args
  const isReferralBonus = walletType === 'referralBonus'
  const otp = !isReferralBonus && walletType === 'bonus' ? await instantOtpCampaign(tx, tenant, args.bonusAwardId) : null
  if (isReferralBonus) {
    if (profit > 0) {
      const wallet = await getWalletByUserIdWithExecutor(tx, userId, tenant)
      if (wallet) {
        const before = Number(wallet.referralBonus ?? 0)
        const meta = { transactionId: txnId, roundId }
        await createWalletLedgerEntry(tx, { tenant, walletId: wallet.id, userId, walletType: 'referralBonus', category: 'casino_win', direction: 'credit', amount: profit, balanceBefore: before, balanceAfter: before + profit, description: 'Casino win (pass-through)', referenceType: 'casino_win', referenceId: txnId, meta })
        await createWalletLedgerEntry(tx, { tenant, walletId: wallet.id, userId, walletType: 'referralBonus', category: 'referral_transfer', direction: 'debit', amount: profit, balanceBefore: before + profit, balanceAfter: before, description: 'Transfer to referral balance', referenceType: 'casino_win', referenceId: txnId, meta })
      }
      await creditReferralBalanceForCasino(tx, userId, tenant, profit, { type: 'casino_win', transactionId: txnId, roundId, subType: 'referral_bonus_profit' })
    }
  } else if (otp) {
    if (profit > 0) {
      const wallet = await getWalletByUserIdWithExecutor(tx, userId, tenant)
      const bonusAwardId = args.bonusAwardId
      if (wallet) {
        const before = Number(wallet.bonus ?? 0)
        const meta = { transactionId: txnId, roundId, bonusAwardId }
        await createWalletLedgerEntry(tx, { tenant, walletId: wallet.id, userId, walletType: 'bonus', category: 'casino_win', direction: 'credit', amount: profit, balanceBefore: before, balanceAfter: before + profit, description: 'Casino win (pass-through)', referenceType: 'bonus_to_cash', referenceId: txnId, meta })
        await createWalletLedgerEntry(tx, { tenant, walletId: wallet.id, userId, walletType: 'bonus', category: 'bonus_transfer', direction: 'debit', amount: profit, balanceBefore: before + profit, balanceAfter: before, description: 'Transfer to cash', referenceType: 'bonus_to_cash', referenceId: txnId, meta })
      }
      await creditWalletForCasino(tx, userId, tenant, profit, 'cash', {
        type: 'bonus_to_cash',
        remark: 'BONUS TO CASH',
        transactionId: txnId,
        roundId,
        bonusAwardId: bonusAwardId ?? undefined,
        campaignId: otp.campaignId,
      })
      const { deductWhitelabelCredit } = await import('@shared/services/whitelabelCreditDeduct.js')
      const currency = await getWhitelabelCurrency(tenant)
      await deductWhitelabelCredit(tx, tenant, profit, currency, `Instant OTP bonus profit to cash - userId=${userId} betId=${args.betId}`, { userId })
    }
  } else if (amount > 0) {
    // A bonus-wallet win whose card expired or was forfeited goes to no wallet, with a ledger note (bonusLateWin.ts).
    await creditCasinoPayout(tx, userId, tenant, amount, walletType, { type: 'casino_win', transactionId: txnId, roundId }, {
      betRef: casinoBetRef('qtech', args.betId), bonusAwardId: args.bonusAwardId, placedAt: args.placedAt, kind: 'win', provider: 'qtechcasino',
    })
  }
  return { instantOtp: !!otp }
}

/** The bet a deposit's referenceId names: the withdrawal it pays (betId), else the round's first. */
function referenceBet(roundBets: CasinoBetRow[], betId: string | undefined): CasinoBetRow | null {
  return (betId ? roundBets.find((b) => b.transactionId === betId) : undefined) ?? roundBets[0] ?? null
}

// ═══════════════════════════════════════════════════════════
// Verify Session (3.1) — GET /accounts/{playerId}/session
// ═══════════════════════════════════════════════════════════

export async function handleQtechVerifySession(playerId: string, walletSession: string, gameId: string | undefined): Promise<QtechResponse> {
  return runQtechTransaction(async (tx) => {
    const found = await getQtechSession(walletSession, tx)
    if (!found || found.expired) return qtechError('INVALID_TOKEN', 'Missing, invalid or expired wallet session')
    const { session } = found
    if (String(session.userId) !== playerId) return qtechError('INVALID_TOKEN', 'The wallet session does not belong to this player')
    const user = await loadUser(tx, session.userId, session.tenant)
    if (!user) return qtechError('INVALID_TOKEN', 'Missing, invalid or expired wallet session')

    const refusal = await newStakeRefusal(tx, user)
    if (refusal) return refusal
    const game = gameId ? await getCasinoGameByExternalIdAndProviderKey(gameId, QTECH_PROVIDER_KEY, tx) : null
    if (game) {
      const gameRefusal = await checkCasinoGameAccess(tx, { tenant: user.tenant, userId: user.id, gameId: game.id })
      if (gameRefusal) return qtechError('ACCOUNT_BLOCKED', gameRefusal.message)
    }

    const currency = await getWhitelabelCurrency(user.tenant)
    const walletType = casinoWalletTypeFor(isCreditPlayer(user.playerType), session.walletType)
    return ok(200, await readBalance(tx, user.id, user.tenant, currency, walletType), currency)
  })
}

// ═══════════════════════════════════════════════════════════
// Get Balance (3.2) — GET /accounts/{playerId}/balance
// ═══════════════════════════════════════════════════════════

/** Works with an expired or missing session (manual 3.2) and for a player blocked since launch. */
export async function handleQtechBalance(playerId: string, walletSession: string | undefined): Promise<QtechResponse> {
  return runQtechTransaction(async (tx) => {
    const { user, sessionWalletType } = await resolvePlayer(tx, playerId, walletSession)
    const currency = await getWhitelabelCurrency(user.tenant)
    const walletType = casinoWalletTypeFor(isCreditPlayer(user.playerType), sessionWalletType)
    return ok(200, await readBalance(tx, user.id, user.tenant, currency, walletType), currency)
  })
}

// ═══════════════════════════════════════════════════════════
// Withdrawal (3.3) — POST /transactions, txnType DEBIT
// ═══════════════════════════════════════════════════════════

export async function handleQtechDebit(body: QtechTransactionBody, walletSession: string): Promise<QtechResponse> {
  return runQtechTransaction(async (tx, afterCommit) => {
    const found = await getQtechSession(walletSession, tx)
    if (!found) return qtechError('INVALID_TOKEN', 'Missing, invalid or expired wallet session')
    const { session } = found
    if (String(session.userId) !== body.playerId) return qtechError('INVALID_TOKEN', 'The wallet session does not belong to this player')
    const userId = session.userId
    const tenant = session.tenant

    // A rollback that overtakes its own in-flight withdrawal takes the same key and waits here.
    await lockQtechKey(tx, `bet:${body.txnId}`)
    await lockQtechKey(tx, `round:${userId}:${body.roundId}`)

    const amount = money(body.amount)
    if (!(amount >= 0)) return qtechError('REQUEST_DECLINED', 'Invalid amount')
    const currency = await getWhitelabelCurrency(tenant)
    if (currencyMismatch(body.currency, currency)) {
      return qtechError('REQUEST_DECLINED', `Currency ${body.currency} does not match the player wallet (${currency})`)
    }
    const user = await loadUser(tx, userId, tenant)
    if (!user) return qtechError('ACCOUNT_BLOCKED', 'The player account is blocked')
    const creditPlayer = isCreditPlayer(user.playerType)

    // A retry must return the original response (manual 2.8), ahead of every gate: a stake we
    // already took stays acknowledged even if the player was blocked or the session expired since.
    const prior = await findBetsByTransactionIdAnyStatus(userId, body.txnId, tx)
    if (prior.length) {
      const qtBet = await findQtechBetByTransactionId(userId, body.txnId, tx)
      if (!qtBet) {
        console.warn(`${LOG_PREFIX} debit refused: txnId already used by another provider`, { userId, txnId: body.txnId })
        return qtechError('REQUEST_DECLINED', 'Transaction id already used')
      }
      const priorWallet = casinoWalletTypeFor(creditPlayer, qtBet.walletType)
      console.log(`${LOG_PREFIX} debit replay`, { userId, txnId: body.txnId, betId: qtBet.id })
      return ok(201, await readBalance(tx, userId, tenant, currency, priorWallet), currency, qtBet.id)
    }

    if (found.expired) return qtechError('INVALID_TOKEN', 'The wallet session has expired')
    const refusal = await newStakeRefusal(tx, user)
    if (refusal) return refusal

    const game = await getCasinoGameByExternalIdAndProviderKey(body.gameId, QTECH_PROVIDER_KEY, tx)
    if (!game) return qtechError('REQUEST_DECLINED', 'Game not found')

    const walletType = casinoWalletTypeFor(creditPlayer, session.walletType)
    // A free / bonus round: amount 0 with a bonus type, the stake riding in bonusBetAmount
    // (manual 2.6). Nothing to debit, so it skips the stake limits; it still records the round.
    const isBonusRound = amount === 0 && body.bonusType != null
    if (amount === 0 && !isBonusRound) return qtechError('REQUEST_DECLINED', 'Invalid amount')

    const settings = await getCasinoBetSettings(tenant, game.id, String(userId), tx)
    if (!isBonusRound) {
      if (settings?.minStake != null && amount < settings.minStake) return qtechError('LIMIT_EXCEEDED', 'Stake below the game minimum')
      if (settings?.maxStake != null && amount > settings.maxStake) return qtechError('LIMIT_EXCEEDED', 'Stake above the game maximum')
    }
    const gameRefusal = await checkCasinoGameAccess(tx, { tenant, userId, gameId: game.id, settings })
    if (gameRefusal) return qtechError(qtechGameAccessCode(gameRefusal), gameRefusal.message)

    const wallet = await ensureWalletWithExecutor(tx, userId, tenant, currency)
    if (!isBonusRound) {
      const limit = await stakeLimitRefusal(tx, { userId, tenant, amount, roundId: body.roundId, exposure: Number(wallet.exposure ?? 0) })
      if (limit) return qtechError('LIMIT_EXCEEDED', limit)
      if (amount > walletBalance(wallet, walletType)) {
        return qtechError('INSUFFICIENT_FUNDS', 'Not enough funds for the debit operation')
      }
    }

    const bonusAwardId = walletType === 'bonus' ? await getActiveCasinoBonusAwardId(userId, tenant, tx) : null
    if (!isBonusRound) {
      try {
        // A credit player's chips are cash, so this takes their stake too.
        await debitWalletForCasino(tx, userId, tenant, amount, walletType, {
          type: 'casino_bet',
          transactionId: body.txnId,
          roundId: body.roundId,
        }, currency)
      } catch (err) {
        // The pre-check above read without the row lock; this is the re-check under it.
        if (err instanceof Error && /^Insufficient balance for casino debit/.test(err.message)) {
          decline('INSUFFICIENT_FUNDS', 'Not enough funds for the debit operation')
        }
        throw err
      }
    }

    const metadata: Record<string, unknown> = {}
    if (body.bonusType) metadata.qtBonusType = body.bonusType
    if (body.bonusPromoCode) metadata.qtBonusPromoCode = body.bonusPromoCode
    if (body.bonusBetAmount != null) metadata.qtBonusBetAmount = body.bonusBetAmount
    if (body.clientRoundId) metadata.qtClientRoundId = body.clientRoundId
    const bet = await createCasinoBet({
      tenant,
      whitelabelId: tenant,
      userId,
      gameId: game.id,
      gameName: game.name,
      providerId: game.providerId,
      vendorId: game.vendorId,
      vendorName: game.vendorName,
      tableId: body.tableId ?? game.tableId,
      stake: String(amount),
      transactionId: body.txnId,
      gameRoundId: body.roundId,
      walletType,
      bonusAwardId,
      currency,
      metadata,
    }, tx)

    // As on GMAG: the stake that empties an instant-OTP bonus wallet completes its award.
    const otp = walletType === 'bonus' ? await instantOtpCampaign(tx, tenant, bonusAwardId) : null
    if (!isBonusRound && otp && bonusAwardId != null) {
      const after = await getWalletByUserIdWithExecutor(tx, userId, tenant)
      if (after && Number(after.bonus ?? 0) === 0) {
        await tx.update(bonusAwards).set({ status: 'completed', completedAt: new Date() }).where(eq(bonusAwards.id, bonusAwardId))
      }
    }

    // completed="true" on a withdrawal: the round is over and no deposit follows, so it is lost.
    if (body.completed === 'true') {
      await updateBetResult(bet.id, {
        status: 'lost',
        netAmount: String(-amount),
        winAmount: '0',
        payout: '0',
        resultTransactionId: body.txnId,
      }, tx)
      if (amount > 0 && !creditPlayer) {
        if (walletType !== 'referralBonus' && !otp) {
          await updateBonusWagering(userId, tenant, amount, 'casino', String(game.id), walletType, tx, {
            placedAt: bet.createdAt,
            betRef: casinoBetRef('qtech', bet.id),
          })
        }
        queueReferralSettlement(afterCommit, { tenant, userId, currency, items: [{ betId: bet.id, netRevenue: -amount }] })
      }
    }

    console.log(`${LOG_PREFIX} debit ok`, { userId, txnId: body.txnId, roundId: body.roundId, amount, walletType, completed: body.completed })
    return ok(201, await readBalance(tx, userId, tenant, currency, walletType), currency, bet.id)
  })
}

// ═══════════════════════════════════════════════════════════
// Deposit (3.4) — POST /transactions, txnType CREDIT
// ═══════════════════════════════════════════════════════════

/**
 * A round may carry several deposits; only the last has completed="true" (manual 2.5, example 6).
 * Each deposit moves the wallet as it arrives. Interim ones are banked on the open bets and the
 * completing one settles the round once, on the cumulative payout. Works with an expired or
 * missing session and for a player blocked since the stake.
 */
export async function handleQtechCredit(body: QtechTransactionBody, walletSession: string | undefined): Promise<QtechResponse> {
  return runQtechTransaction(async (tx, afterCommit) => {
    const { user, sessionWalletType } = await resolvePlayer(tx, body.playerId, walletSession)
    const userId = user.id
    const tenant = user.tenant

    await lockQtechKey(tx, `credit:${body.txnId}`)
    await lockQtechKey(tx, `round:${userId}:${body.roundId}`)

    const amount = money(body.amount)
    if (!(amount >= 0)) return qtechError('REQUEST_DECLINED', 'Invalid amount')
    const currency = await getWhitelabelCurrency(tenant)
    if (currencyMismatch(body.currency, currency)) {
      return qtechError('REQUEST_DECLINED', `Currency ${body.currency} does not match the player wallet (${currency})`)
    }
    const creditPlayer = isCreditPlayer(user.playerType)

    // The once-only key for this deposit. result_transaction_id cannot serve: only the
    // completing deposit of a multi-deposit round writes it. Declines below throw, so a declined
    // deposit leaves no receipt and its retry is judged afresh.
    const receipt = await claimQtechReceipt(tx, { tenant, operation: 'credit', transId: body.txnId, userId, amount })
    const roundBets = await findQtechRoundBets(userId, body.roundId, tx)
    const refBet = referenceBet(roundBets, body.betId)
    if (!receipt.claimed) {
      if (receipt.userId != null && receipt.userId !== userId) return qtechError('REQUEST_DECLINED', 'Transaction id already used')
      const replayWallet = casinoWalletTypeFor(creditPlayer, refBet?.walletType ?? sessionWalletType)
      console.log(`${LOG_PREFIX} credit replay`, { userId, txnId: body.txnId })
      return ok(201, await readBalance(tx, userId, tenant, currency, replayWallet), currency, refBet?.id ?? body.txnId)
    }

    if (!refBet) {
      // A 0-amount deposit closes a round that paid nothing (manual 2.5); with no bet there is
      // nothing to settle. Any other amount on an unknown round is refused.
      if (amount === 0) {
        const wt = casinoWalletTypeFor(creditPlayer, sessionWalletType)
        return ok(201, await readBalance(tx, userId, tenant, currency, wt), currency, body.txnId)
      }
      console.warn(`${LOG_PREFIX} credit refused: no bet in round`, { userId, txnId: body.txnId, roundId: body.roundId, amount })
      decline('REQUEST_DECLINED', 'No bet found for this round')
    }

    const walletType = casinoWalletTypeFor(creditPlayer, refBet.walletType)
    await ensureWalletWithExecutor(tx, userId, tenant, currency)
    const active = roundBets.filter((b) => b.status === 'active')

    if (!active.length) {
      if (roundBets.some(isAdminResolvedQtechBet)) {
        // An admin closed this round by hand (owner 2026-12-14): QT's late money is not paid; the admins decide.
        console.warn(`${LOG_PREFIX} deposit on a round an admin resolved NOT paid`, { userId, txnId: body.txnId, roundId: body.roundId, amount })
        if (amount > 0) {
          queueLateMoneyAlert(afterCommit, {
            tenant, userId, roundId: body.roundId, txnId: body.txnId, operation: 'deposit', amount, currency, betIds: roundBets.map((b) => b.id),
          })
        }
        return ok(201, await readBalance(tx, userId, tenant, currency, walletType), currency, refBet.id)
      }
      if (roundBets.every((b) => b.status === 'void')) {
        // Every stake of the round was rolled back and refunded; paying on it would mint money.
        console.warn(`${LOG_PREFIX} deposit on a fully rolled-back round NOT paid`, { userId, txnId: body.txnId, roundId: body.roundId, amount })
        return ok(201, await readBalance(tx, userId, tenant, currency, walletType), currency, refBet.id)
      }
      // A further deposit on a round already settled: paid as an additional win (GMAG's rule),
      // with no stake against it.
      if (amount > 0) {
        await payQtechWin(tx, {
          userId, tenant, walletType, amount, profit: amount, bonusAwardId: refBet.bonusAwardId,
          txnId: body.txnId, roundId: body.roundId, betId: refBet.id, placedAt: roundPlacedAt(roundBets),
        })
        console.warn(`${LOG_PREFIX} deposit on a settled round paid as an additional win`, { userId, txnId: body.txnId, roundId: body.roundId, amount })
      }
      return ok(201, await readBalance(tx, userId, tenant, currency, walletType), currency, refBet.id)
    }

    const isRoundComplete = body.completed === 'true'
    const totalStake = money(active.reduce((s, b) => s + Number(b.stake ?? 0), 0))
    const priorPayout = money(active.reduce((s, b) => s + qtechInterimPayout(b), 0))
    const roundPayout = money(priorPayout + amount)
    // The profit this deposit adds to the round, so a round that clears its stake only across
    // several deposits still passes its profit through once.
    const profit = money(Math.max(roundPayout - totalStake, 0) - Math.max(priorPayout - totalStake, 0))

    let transitioned = false
    let netParts: number[] = []
    if (isRoundComplete) {
      const payoutParts = splitAmount(roundPayout, active.length)
      netParts = active.map((b, i) => money((payoutParts[i] ?? 0) - Number(b.stake ?? 0)))
      const status: 'won' | 'lost' = roundPayout > 0 ? 'won' : 'lost'
      for (const [i, bet] of active.entries()) {
        const updated = await updateBetResult(bet.id, {
          status,
          netAmount: String(netParts[i] ?? 0),
          winAmount: String(payoutParts[i] ?? 0),
          payout: String(payoutParts[i] ?? 0),
          resultTransactionId: body.txnId,
        }, tx)
        if (updated) transitioned = true
      }
    } else {
      const parts = splitAmount(amount, active.length)
      for (const [i, bet] of active.entries()) {
        if (await addQtechInterimPayout(bet.id, parts[i] ?? 0, tx)) transitioned = true
      }
    }
    if (!transitioned) {
      // Under the round lock this cannot happen; never pay a win that matched no open bet.
      console.warn(`${LOG_PREFIX} deposit matched no open bet, NOT paid`, { userId, txnId: body.txnId, roundId: body.roundId, amount })
      return ok(201, await readBalance(tx, userId, tenant, currency, walletType), currency, refBet.id)
    }

    const bonusAwardId = active[0].bonusAwardId
    const { instantOtp } = await payQtechWin(tx, {
      userId, tenant, walletType, amount, profit, bonusAwardId, txnId: body.txnId, roundId: body.roundId, betId: refBet.id,
      placedAt: roundPlacedAt(active),
    })

    if (isRoundComplete && !creditPlayer) {
      // Wagering counts the round's stake once, when it settles (bet ref of its first open bet row), and only toward
      // cards activated before it was staked.
      if (walletType !== 'referralBonus' && !instantOtp) {
        const gameId = active[0].gameId ? String(active[0].gameId) : undefined
        await updateBonusWagering(userId, tenant, totalStake, 'casino', gameId, walletType, tx, {
          placedAt: roundPlacedAt(active),
          betRef: casinoBetRef('qtech', active[0].id),
        })
      }
      if (roundPayout - totalStake < 0) {
        queueReferralSettlement(afterCommit, {
          tenant, userId, currency: active[0].currency ?? currency,
          items: active.map((b, i) => ({ betId: b.id, netRevenue: netParts[i] ?? 0 })),
        })
      }
    }

    console.log(`${LOG_PREFIX} credit ok`, { userId, txnId: body.txnId, roundId: body.roundId, amount, completed: body.completed, walletType })
    return ok(201, await readBalance(tx, userId, tenant, currency, walletType), currency, refBet.id)
  })
}

// ═══════════════════════════════════════════════════════════
// Rollback (3.5) — POST /transactions/rollback
// ═══════════════════════════════════════════════════════════

/**
 * Return a withdrawal's stake. betId is the original DEBIT txnId. An unknown bet is a success
 * with no referenceId (manual 3.5: a missing transaction counts as rolled back). Works with an
 * expired or missing session and for a player blocked since the stake.
 */
export async function handleQtechRollback(body: QtechRollbackBody, walletSession: string | undefined): Promise<QtechResponse> {
  return runQtechTransaction(async (tx, afterCommit) => {
    const { user, sessionWalletType } = await resolvePlayer(tx, body.playerId, walletSession)
    const userId = user.id
    const tenant = user.tenant

    // Same key as the withdrawal: a rollback that overtakes its debit waits for it to commit.
    await lockQtechKey(tx, `bet:${body.betId}`)
    await lockQtechKey(tx, `round:${userId}:${body.roundId}`)

    const currency = await getWhitelabelCurrency(tenant)
    if (currencyMismatch(body.currency, currency)) {
      return qtechError('REQUEST_DECLINED', `Currency ${body.currency} does not match the player wallet (${currency})`)
    }
    const creditPlayer = isCreditPlayer(user.playerType)

    const bet = await findQtechBetByTransactionId(userId, body.betId, tx)
    if (!bet) {
      console.log(`${LOG_PREFIX} rollback of an unknown bet acknowledged`, { userId, betId: body.betId, txnId: body.txnId })
      const wt = casinoWalletTypeFor(creditPlayer, sessionWalletType)
      return ok(200, await readBalance(tx, userId, tenant, currency, wt), currency)
    }
    const walletType = casinoWalletTypeFor(creditPlayer, bet.walletType)
    if (bet.status === 'void') {
      return ok(200, await readBalance(tx, userId, tenant, currency, walletType), currency, bet.id)
    }

    // Refundable: an open bet with no interim payout, or a bet its own withdrawal settled as lost
    // (completed="true"), which QT rolls back when it timed out waiting for our answer.
    const settledByOwnDebit = bet.status === 'lost' && bet.resultTransactionId === bet.transactionId
    const refundable = (bet.status === 'active' && qtechInterimPayout(bet) <= 0) || settledByOwnDebit
    if (!refundable && isAdminResolvedQtechBet(bet)) {
      // An admin settled this bet by hand (owner 2026-12-14): nothing moves; the admins decide.
      console.warn(`${LOG_PREFIX} rollback of a bet an admin settled acknowledged WITHOUT reversal`, { userId, betId: body.betId, txnId: body.txnId, status: bet.status })
      queueLateMoneyAlert(afterCommit, {
        tenant, userId, roundId: bet.gameRoundId ?? body.roundId, txnId: body.txnId, operation: 'rollback', amount: Number(bet.stake ?? 0), currency, betIds: [bet.id],
      })
      return ok(200, await readBalance(tx, userId, tenant, currency, walletType), currency, bet.id)
    }
    if (!refundable) {
      // Reversing a paid win needs a claw-back the manual does not define (rollbacks come before
      // deposits, manual 2.5). Acknowledge, move no money, and make it loud (as GMAG does).
      console.warn(`${LOG_PREFIX} rollback acknowledged WITHOUT reversal`, {
        userId, betId: body.betId, txnId: body.txnId, status: bet.status, stake: bet.stake, interimPayout: qtechInterimPayout(bet),
        reason: 'rollback_after_payout',
      })
      return ok(200, await readBalance(tx, userId, tenant, currency, walletType), currency, bet.id)
    }

    const voided = await voidQtechBet(bet.id, body.txnId, settledByOwnDebit ? ['lost'] : ['active'], tx)
    if (voided) {
      const stake = money(Number(bet.stake ?? 0))
      // GMAG's rule: an instant-OTP bonus stake is not returned to the bonus wallet.
      const otp = walletType === 'bonus' ? await instantOtpCampaign(tx, tenant, bet.bonusAwardId) : null
      if (stake > 0 && !otp) {
        await ensureWalletWithExecutor(tx, userId, tenant, currency)
        // A bonus stake whose card expired or was forfeited goes back into no wallet, with a ledger note (bonusLateWin.ts).
        await creditCasinoPayout(tx, userId, tenant, stake, walletType, {
          type: 'casino_rollback',
          // The ORIGINAL bet's id, the one its debit ledger rows carry, so GW's cleanup tools can
          // correlate the refund with the placement.
          transactionId: bet.transactionId ?? body.betId,
          roundId: bet.gameRoundId ?? body.roundId,
        }, { betRef: casinoBetRef('qtech', bet.id), bonusAwardId: bet.bonusAwardId, placedAt: bet.createdAt, kind: 'refund', provider: 'qtechcasino' })
      }
      // A withdrawal that settled itself (completed="true") counted its stake then: it comes back off a card that is
      // still active. An open bet never counted, so there is nothing to reverse (no row).
      if (settledByOwnDebit && !creditPlayer) await reverseBonusWagering(tx, { userId, tenant, betRef: casinoBetRef('qtech', bet.id) })
      if (!creditPlayer) queueReferralReversal(afterCommit, { tenant, userId, betId: bet.id })
      console.log(`${LOG_PREFIX} rollback ok`, { userId, betId: body.betId, txnId: body.txnId, stake, walletType })
    }
    return ok(200, await readBalance(tx, userId, tenant, currency, walletType), currency, bet.id)
  })
}

// ═══════════════════════════════════════════════════════════
// Rewards (3.7) — POST /bonus/rewards
// ═══════════════════════════════════════════════════════════

/** A tournament / campaign payout with no bet behind it: cash, once per txnId, blocked or not. */
export async function handleQtechRewards(body: QtechRewardsBody): Promise<QtechResponse> {
  const amount = money(body.amount)
  if (!(amount > 0)) return qtechError('REQUEST_DECLINED', 'Invalid amount')
  const userId = parseQtechPlayerId(body.playerId)
  if (userId == null) return qtechError('REQUEST_DECLINED', 'Unknown player')
  return runQtechTransaction(async (tx) => {
    const user = await loadUser(tx, userId)
    if (!user) return qtechError('REQUEST_DECLINED', 'Unknown player')
    const tenant = user.tenant
    await lockQtechKey(tx, `reward:${body.txnId}`)
    const currency = await getWhitelabelCurrency(tenant)
    if (currencyMismatch(body.currency, currency)) {
      return qtechError('REQUEST_DECLINED', `Currency ${body.currency} does not match the player wallet (${currency})`)
    }
    const receipt = await claimQtechReceipt(tx, { tenant, operation: 'reward', transId: body.txnId, userId, amount })
    if (!receipt.claimed) {
      if (receipt.userId != null && receipt.userId !== userId) return qtechError('REQUEST_DECLINED', 'Transaction id already used')
      console.log(`${LOG_PREFIX} reward replay`, { userId, txnId: body.txnId })
      return ok(201, await readBalance(tx, userId, tenant, currency, 'cash'), currency, body.txnId)
    }
    await ensureWalletWithExecutor(tx, userId, tenant, currency)
    // Cash for every player: a credit player's chips are cash too.
    await creditWalletForCasino(tx, userId, tenant, amount, 'cash', {
      type: 'casino_payup',
      transactionId: body.txnId,
      roundId: '',
      rewardType: body.rewardType,
      rewardTitle: body.rewardTitle,
    })
    console.log(`${LOG_PREFIX} reward ok`, { userId, txnId: body.txnId, amount, rewardType: body.rewardType })
    return ok(201, await readBalance(tx, userId, tenant, currency, 'cash'), currency, body.txnId)
  })
}
