import { eq, sql } from 'drizzle-orm'
import { loadPlayerDomains } from '@shared/access/playerDomains.js'
import { bonusAwards, users } from '@shared/db/schema.js'
import { centsToPgaAmount } from '@shared/casino/pgaApi.js'
import { pgaExternalId } from '@shared/casino/pgaCatalogue.js'
import { isCreditPlayer } from '@shared/services/credit/isCreditPlayer.js'
import { createWalletLedgerEntry } from '@shared/services/walletLedgerService.js'
import { updateBonusWagering } from '@shared/services/bonusService.js'
import { casinoBetRef, lockPlayerWallet, reverseBonusWagering } from '@shared/services/bonusWageringContributions.js'
import { bonusCardOfBet, cardForfeitsBonusMoney, cardHasEnded, recordForfeitedBonusMoney, type BonusCardOfBet } from '@shared/services/bonusLateWin.js'
import { db } from '../../db/client.js'
import { createCasinoBet, type CasinoBetRow } from '../../repos/casinoBetsRepo.js'
import { getCasinoBetSettings, getCasinoGameByExternalIdAndProviderKey, getCasinoGameById, type CasinoGameRow } from '../../repos/casinoGameRepo.js'
import {
  creditReferralBalanceForCasino,
  creditWalletForCasino,
  creditCasinoPayout,
  debitWalletForCasino,
  type CasinoWalletType,
} from '../../repos/casinoWalletRepo.js'
import {
  PGA_PROVIDER_KEY,
  findPgaBetById,
  findPgaRoundBet,
  findPgaSession,
  findPgaTransaction,
  insertPgaTransaction,
  lockPgaKey,
  markPgaRolledBack,
  reversePgaWalletMove,
  updatePgaRoundBet,
  type PgaMove,
  type PgaSessionRow,
  type PgaTransactionInsert,
  type PgaTransactionRow,
} from '../../repos/pgaCasinoRepo.js'
import { getActiveCasinoBonusAwardId } from '../../repos/userAppRepo.js'
import { ensureWalletWithExecutor, getWalletByUserIdWithExecutor } from '../../repos/userRepo.js'
import { getWhitelabelCurrency } from '../../shared/whitelabelConfig.js'
import { checkPlayerAgentBettingGate } from '../userApp/services/agentBettingGate.js'
import { casinoWalletTypeFor } from './casinoCreditPlayer.js'
import { checkCasinoGameAccess, type CasinoGameAccessRefusal } from './casinoGameAccess.js'
import type { PgaBalanceBody, PgaRollbackBody, PgaTransactionBody } from './pgaCallbackSchemas.js'
import { blockPgaPlayer } from './pgaPlayerSync.js'
import { instantOtpCampaign, stakeLimitRefusal } from './qtechCasinoService.js'

/**
 * PGA (Power Game Aggregator) seamless wallet: the operator side of guide §4 (/balance,
 * /transaction, /rollback), with GW's money rules (the same as GMAG and QTech):
 *  - a credit player's chips are wallet cash, so their stakes, wins and refunds move cash, with no
 *    bonus wagering and no referral loss-share;
 *  - wins on a referral-bonus wallet pay only the profit, into referral balance; wins on an
 *    instant-OTP bonus pay only the profit, into cash;
 *  - a stake (a debit that takes money) applies the account, domain, agent-branch, per-game and
 *    limit gates; a 0.00 debit (a free spin), payouts, rollbacks and balance reads do not, so free
 *    rounds already granted and rounds already open still settle for a player who has since been
 *    blocked (§4.2 rule 5: a credit-only request must succeed).
 *
 * PGA's own rules on top (guide §4.2, §4.3, §7):
 *  - txId is the idempotency key. The first answer, refusals included, is stored in
 *    pga_transactions in the SAME database transaction as the booking, and a repeat of the txId
 *    replays it verbatim (code and balance as they were then). A refusal never turns into a
 *    success on a retry.
 *  - a debit and a credit in one request are booked atomically; neither item moves nothing.
 *  - the funds action follows the item's direction only; `kind` is stored, never branched on.
 *  - a rollback reverses exactly what its /transaction moved, by our record. Taking back a paid
 *    win may leave the balance negative, and still answers OK. A rollback that arrives before its
 *    /transaction leaves a refusal in that txId's place, so the transaction, if it ever arrives,
 *    books nothing.
 *  - money outside a round (no roundId: tips, transfers, campaign payouts, adjustments) moves cash
 *    only, both ways, so bonus funds cannot leave through a transfer and come back as cash.
 *
 * One casino_bets row per (player, PGA round), on PGA's valid-turnover basis (§6.2, a hard rule:
 * turnover, promotion thresholds, VIP progression and rebates may only use stats.validBet /
 * validWin): stake = valid bet, payout = valid win, so GW's turnover, commission and GGR (stake -
 * payout) agree with PGA's hourly report (§3.6, checklist 20). The money the round moved is kept in
 * metadata (pgaDebitCents / pgaCreditCents): a fishing arena's TRANSFER_IN / TRANSFER_OUT moves
 * money that is not turnover. It settles when PGA says the round closed, and its settlement time
 * follows the last movement of money (§3.5 closedAt). The once-per-round work (a profit-only
 * wallet's profit, from the money; bonus wagering; the referral loss-share) is recorded in the
 * row's metadata, so a change after settlement (a late credit, a rollback) books only the
 * difference. Each callback is one db.transaction; callbacks are serialised by advisory
 * locks (own txId, then a rollback's referenced txId, then the round) taken before any wallet
 * row lock.
 */

export { PGA_PROVIDER_KEY }
const LOG_PREFIX = '[PgaCasino]'

/** The §8 codes a wallet endpoint may answer with. Anything outside this set makes PGA retry. */
export type PgaWalletCode =
  | 'OK'
  | 'INSUFFICIENT_FUNDS'
  | 'PLAYER_NOT_FOUND'
  | 'SESSION_EXPIRED'
  | 'BET_LIMIT_EXCEEDED'
  | 'INVALID_SIGNATURE'
  | 'VALIDATION_ERROR'
  | 'RETRYABLE_ERROR'
  | 'NON_RETRYABLE_ERROR'

export interface PgaWalletResponse {
  code: PgaWalletCode
  balance?: string
  currency?: string
  message?: string
}

type Tx = typeof db
type AfterCommit = Array<() => Promise<void>>

interface Outcome {
  code: PgaWalletCode
  message?: string
  /** The balance to report, in minor units; null when there is no player wallet to read. */
  balanceCents: number | null
  currency?: string
  /** Fields of the ledger row this outcome writes. */
  row?: Partial<PgaTransactionInsert>
}

/** A refusal found after a write: thrown so the booking savepoint rolls back, then stored. */
class PgaDecline extends Error {
  constructor(readonly code: PgaWalletCode, message: string, readonly balanceOf: BalanceTarget | null) {
    super(message)
  }
}

interface BalanceTarget {
  userId: number
  tenant: string
  currency: string
  walletType: CasinoWalletType
}

function toResponse(code: PgaWalletCode, balanceCents: number | null | undefined, currency: string | null | undefined, message?: string | null): PgaWalletResponse {
  const out: PgaWalletResponse = { code }
  if (balanceCents != null && currency) {
    out.balance = centsToPgaAmount(balanceCents)
    out.currency = currency
  }
  if (code !== 'OK' && message) out.message = message
  return out
}

/** A stored answer, replayed verbatim (§7.1 rule 1 and 2). */
function replay(row: PgaTransactionRow): PgaWalletResponse {
  const cents = row.balance != null ? Math.round(Number(row.balance) * 100) : null
  return toResponse(row.code as PgaWalletCode, cents, row.currency, row.message)
}

function cents(value: string | number | null | undefined): number {
  const n = Number(value ?? 0)
  return Number.isFinite(n) ? Math.round(n * 100) : 0
}

function rupees(c: number): string {
  return (c / 100).toFixed(2)
}

/** What /balance and every answer report: spendable cash (cash minus sports exposure), bonus or referral bonus. */
function walletCents(
  wallet: { cash?: string | null; bonus?: string | null; referralBonus?: string | null; exposure?: string | null },
  walletType: CasinoWalletType
): number {
  if (walletType === 'referralBonus') return cents(wallet.referralBonus)
  if (walletType === 'bonus') return cents(wallet.bonus)
  return cents(wallet.cash) - cents(wallet.exposure)
}

async function readBalanceCents(tx: Tx, t: BalanceTarget): Promise<number> {
  const wallet = await ensureWalletWithExecutor(tx, t.userId, t.tenant, t.currency)
  return walletCents(wallet, t.walletType)
}

function currencyMismatch(bodyCurrency: string | null | undefined, walletCurrency: string): boolean {
  if (!bodyCurrency) return false
  return bodyCurrency.trim().toUpperCase() !== walletCurrency.trim().toUpperCase()
}

type PgaUser = { id: number; tenant: string; status: string; casinoBetAllowed: boolean; playerType: string | null }

/** Our playerId is users.id as a string (sent on /launch). */
export function parsePgaPlayerId(playerId: string): number | null {
  if (!/^\d{1,10}$/.test(playerId)) return null
  const n = Number(playerId)
  return Number.isSafeInteger(n) && n > 0 && n <= 2147483647 ? n : null
}

async function loadPlayer(tx: Tx, playerId: string): Promise<PgaUser | null> {
  const userId = parsePgaPlayerId(playerId)
  if (userId == null) return null
  const [row] = await tx
    .select({ id: users.id, tenant: users.tenant, status: users.status, casinoBetAllowed: users.casinoBetAllowed, playerType: users.playerType })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  return (row as PgaUser | undefined) ?? null
}

/** The gates on a new stake: account, the player's casino domain, the agent branch. Null admits. */
async function playRefusal(tx: Tx, user: PgaUser): Promise<string | null> {
  if (user.status !== 'active' || !user.casinoBetAllowed) return 'The player account is blocked'
  const domain = (await loadPlayerDomains(tx, user.tenant, user.id)).casino
  if (!domain.canBet) return domain.message || 'Casino betting is unavailable'
  const agentGate = await checkPlayerAgentBettingGate(tx, { userId: user.id, tenant: user.tenant }, 'casino')
  if (!agentGate.ok) return agentGate.message
  return null
}

/** Max Win reached and betting switched off are limits; premium-only and VIP-tier games refuse the player. */
export function pgaGameAccessCode(refusal: CasinoGameAccessRefusal): PgaWalletCode {
  return refusal.reason === 'max_win_reached' || refusal.reason === 'bet_disabled' ? 'BET_LIMIT_EXCEEDED' : 'SESSION_EXPIRED'
}

/**
 * The game a transaction is attributed to: PGA's gameCode when we list it, else the round's game,
 * else the launched game (a provider's in-game lobby can report a game we do not list, §3.6).
 */
async function resolveGame(tx: Tx, gameCode: string | null, round: CasinoBetRow | null, session: PgaSessionRow | null): Promise<CasinoGameRow | null> {
  if (gameCode) {
    const game = await getCasinoGameByExternalIdAndProviderKey(pgaExternalId(gameCode), PGA_PROVIDER_KEY, tx)
    if (game) return game
  }
  if (round) {
    const game = await getCasinoGameById(round.gameId, tx)
    if (game) return game
  }
  if (session?.gameId != null) return getCasinoGameById(session.gameId, tx)
  return null
}

function queueReferralSettlement(afterCommit: AfterCommit, args: { tenant: string; userId: number; currency: string; betId: string; netRevenue: number }): void {
  afterCommit.push(async () => {
    const { triggerReferralBetSettlement } = await import('../../services/referralBetSettlementTrigger.js')
    try {
      await triggerReferralBetSettlement({ tenant: args.tenant, userId: args.userId, netRevenue: args.netRevenue, currency: args.currency, domain: 'casino', betId: args.betId })
    } catch {}
  })
}

function queueReferralReversal(afterCommit: AfterCommit, args: { tenant: string; userId: number; betId: string }): void {
  afterCommit.push(async () => {
    const { triggerReferralBetSettlementReversal } = await import('../../services/referralBetSettlementTrigger.js')
    try {
      await triggerReferralBetSettlementReversal({ tenant: args.tenant, userId: args.userId, betId: args.betId, domain: 'casino' })
    } catch {}
  })
}

/* ── the round row ── */

/** Running totals of a PGA round, kept in casino_bets.metadata (minor units). */
interface RoundTotals {
  /** Funds basis: money taken for the round (and not given back), money credited. Profit-only payouts. */
  debitCents: number
  creditCents: number
  /** Valid-turnover basis (§6.2): casino_bets stake / payout, wagering, referral. */
  validBetCents: number
  validWinCents: number
}

/** The once-per-round work already booked, so a change after settlement books only the difference. */
interface RoundBook {
  /** Profit passed through so far on a profit-only wallet (referral bonus, instant-OTP bonus). */
  profitPaidCents: number
  /** Valid stake already counted towards bonus wagering. */
  wageredCents: number
  /** The loss (<= 0) the referral loss-share was last settled on, and the tag it was settled under. */
  referralNetCents: number
  referralTag: string | null
  referralGen: number
}

/** How a round's money moves: the wallet it plays from, and whether a win pays only its profit. */
interface RoundFunding {
  walletType: CasinoWalletType
  otp: { campaignId: number } | null
  profitOnly: boolean
}

interface PlayerCtx {
  userId: number
  tenant: string
  currency: string
  creditPlayer: boolean
}

function roundMeta(bet: CasinoBetRow): Record<string, unknown> {
  return (bet.metadata ?? {}) as Record<string, unknown>
}

function metaInt(m: Record<string, unknown>, key: string): number {
  const n = Number(m[key])
  return Number.isFinite(n) ? Math.round(n) : 0
}

function roundTotals(bet: CasinoBetRow): RoundTotals {
  const m = roundMeta(bet)
  return {
    debitCents: metaInt(m, 'pgaDebitCents'),
    creditCents: metaInt(m, 'pgaCreditCents'),
    validBetCents: metaInt(m, 'pgaValidBetCents'),
    validWinCents: metaInt(m, 'pgaValidWinCents'),
  }
}

function roundBook(bet: CasinoBetRow): RoundBook {
  const m = roundMeta(bet)
  return {
    profitPaidCents: metaInt(m, 'pgaProfitPaidCents'),
    wageredCents: metaInt(m, 'pgaWageredCents'),
    referralNetCents: metaInt(m, 'pgaReferralNetCents'),
    referralTag: typeof m.pgaReferralTag === 'string' && m.pgaReferralTag ? m.pgaReferralTag : null,
    referralGen: metaInt(m, 'pgaReferralGen'),
  }
}

/**
 * The bonus-wallet win money a round paid and has not taken back (metadata pgaBonusHeldCents). It runs ahead of the
 * round's credits only after a rollback that did not claw a paid win back because the card had ended; a later credit
 * then pays only the difference (never pay twice, owner 2026-12-12). A round booked before the key: its credits, all
 * of them paid.
 */
function bonusHeldCents(bet: CasinoBetRow): number {
  const m = roundMeta(bet)
  return m.pgaBonusHeldCents == null ? roundTotals(bet).creditCents : metaInt(m, 'pgaBonusHeldCents')
}

async function roundFunding(tx: Tx, tenant: string, creditPlayer: boolean, round: CasinoBetRow): Promise<RoundFunding> {
  const walletType = casinoWalletTypeFor(creditPlayer, round.walletType)
  const otp = walletType === 'bonus' ? await instantOtpCampaign(tx, tenant, round.bonusAwardId) : null
  return { walletType, otp, profitOnly: walletType === 'referralBonus' || otp != null }
}

/** The settled columns of a round, on the valid basis (§6.2). GW's rule on every provider: any payout is 'won'. */
function settledColumns(t: RoundTotals): { status: 'won' | 'lost'; payout: string; winAmount: string; netAmount: string } {
  return {
    status: t.validWinCents > 0 ? 'won' : 'lost',
    payout: rupees(t.validWinCents),
    winAmount: rupees(t.validWinCents),
    netAmount: rupees(t.validWinCents - t.validBetCents),
  }
}

function sameTotals(a: RoundTotals, b: RoundTotals): boolean {
  return a.debitCents === b.debitCents && a.creditCents === b.creditCents && a.validBetCents === b.validBetCents && a.validWinCents === b.validWinCents
}

function isEmptyRound(t: RoundTotals): boolean {
  return t.debitCents === 0 && t.creditCents === 0 && t.validBetCents === 0 && t.validWinCents === 0
}

/** When a round settled: PGA's transactionTime when it is not in the future, else now. */
function settledAtOf(time: Date | null | undefined): Date {
  const now = new Date()
  return time instanceof Date && !Number.isNaN(time.getTime()) && time.getTime() <= now.getTime() ? time : now
}

/**
 * Pass a profit-only round's profit through, or take part of it back (signed cents). A referral-bonus
 * round's profit goes to referral balance; an instant-OTP bonus round's profit goes to cash, out of
 * the whitelabel's credit, and taking it back gives that credit back.
 */
async function moveProfit(
  tx: Tx,
  args: { player: PlayerCtx; funding: RoundFunding; cents: number; txId: string; roundId: string; betId: string; bonusAwardId: number | null }
): Promise<PgaMove[]> {
  const { userId, tenant, currency } = args.player
  const { cents: delta, txId, roundId } = args
  if (delta === 0 || !args.funding.profitOnly) return []
  const referral = args.funding.walletType === 'referralBonus'
  const wallet: PgaMove['wallet'] = referral ? 'referralBalance' : 'cash'
  const amount = Math.abs(delta) / 100

  if (delta < 0) {
    await reversePgaWalletMove(tx, {
      userId, tenant, currency, wallet, cents: delta,
      meta: { transactionId: txId, roundId, provider: PGA_PROVIDER_KEY, reason: 'round profit reduced' },
    })
    if (referral) return [{ wallet, cents: delta, profit: true }]
    const { releaseWhitelabelCredit } = await import('@shared/services/whitelabelCreditDeduct.js')
    await releaseWhitelabelCredit(tx, tenant, amount, currency, `Instant OTP bonus profit taken back - userId=${userId} betId=${args.betId}`, { userId })
    return [{ wallet, cents: delta, profit: true, whitelabelCreditCents: delta }]
  }

  const w = await getWalletByUserIdWithExecutor(tx, userId, tenant)
  if (referral) {
    if (w) {
      const before = Number(w.referralBonus ?? 0)
      const meta = { transactionId: txId, roundId, provider: PGA_PROVIDER_KEY }
      await createWalletLedgerEntry(tx, { tenant, walletId: w.id, userId, walletType: 'referralBonus', category: 'casino_win', direction: 'credit', amount, balanceBefore: before, balanceAfter: before + amount, description: 'Casino win (pass-through)', referenceType: 'casino_win', referenceId: txId, meta })
      await createWalletLedgerEntry(tx, { tenant, walletId: w.id, userId, walletType: 'referralBonus', category: 'referral_transfer', direction: 'debit', amount, balanceBefore: before + amount, balanceAfter: before, description: 'Transfer to referral balance', referenceType: 'casino_win', referenceId: txId, meta })
    }
    await creditReferralBalanceForCasino(tx, userId, tenant, amount, { type: 'casino_win', transactionId: txId, roundId, subType: 'referral_bonus_profit', provider: PGA_PROVIDER_KEY })
    return [{ wallet, cents: delta, profit: true }]
  }
  const bonusAwardId = args.bonusAwardId
  if (w) {
    const before = Number(w.bonus ?? 0)
    const meta = { transactionId: txId, roundId, bonusAwardId, provider: PGA_PROVIDER_KEY }
    await createWalletLedgerEntry(tx, { tenant, walletId: w.id, userId, walletType: 'bonus', category: 'casino_win', direction: 'credit', amount, balanceBefore: before, balanceAfter: before + amount, description: 'Casino win (pass-through)', referenceType: 'bonus_to_cash', referenceId: txId, meta })
    await createWalletLedgerEntry(tx, { tenant, walletId: w.id, userId, walletType: 'bonus', category: 'bonus_transfer', direction: 'debit', amount, balanceBefore: before + amount, balanceAfter: before, description: 'Transfer to cash', referenceType: 'bonus_to_cash', referenceId: txId, meta })
  }
  await creditWalletForCasino(tx, userId, tenant, amount, 'cash', {
    type: 'bonus_to_cash',
    remark: 'BONUS TO CASH',
    transactionId: txId,
    roundId,
    bonusAwardId: bonusAwardId ?? undefined,
    campaignId: args.funding.otp?.campaignId,
    provider: PGA_PROVIDER_KEY,
  })
  const { deductWhitelabelCredit } = await import('@shared/services/whitelabelCreditDeduct.js')
  await deductWhitelabelCredit(tx, tenant, amount, currency, `Instant OTP bonus profit to cash - userId=${userId} betId=${args.betId}`, { userId })
  return [{ wallet, cents: delta, profit: true, whitelabelCreditCents: delta }]
}

/**
 * Write a round's new totals and status, and book the once-per-round work against them:
 *  - a profit-only wallet's profit is trued up to max(credits - debits, 0), whatever the order of
 *    credits, later stakes and rollbacks;
 *  - bonus wagering counts the round's valid stake once it settles, and later only what it grew by;
 *  - the referral loss-share follows the settled loss (valid basis, as the row shows it). Each settlement is booked under its own tag,
 *    because a reversal negates every settlement earning of the tag it is given: a change reverses
 *    the last tag exactly and settles the new loss under a new one.
 * Movements it makes are appended to `moves` (the callback's receipt).
 */
async function updateRound(
  tx: Tx,
  round: CasinoBetRow,
  totals: RoundTotals,
  args: {
    txId: string
    closing: boolean
    rollbackTxId?: string
    settledAt: Date
    extraMeta?: Record<string, unknown>
    player: PlayerCtx
    funding: RoundFunding
    afterCommit: AfterCommit
    moves: PgaMove[]
  }
): Promise<{ from: string; to: string }> {
  const { userId, tenant, currency, creditPlayer } = args.player
  const from = round.status
  const moved = !sameTotals(roundTotals(round), totals)
  const set: Record<string, unknown> = { stake: rupees(totals.validBetCents) }
  let to = from
  if (args.rollbackTxId && isEmptyRound(totals)) {
    to = 'void'
    Object.assign(set, { status: 'void', rollbackTransactionId: args.rollbackTxId, payout: null, winAmount: null, netAmount: null, excludeFromAdminRunning: false })
  } else if (!args.closing && (from === 'active' || from === 'void')) {
    // Open round: payout columns stay empty until it settles. A round voided by a rollback that
    // gets new money in the same roundId is open again.
    if (from === 'void') {
      to = 'active'
      Object.assign(set, { status: 'active', payout: null, winAmount: null, netAmount: null, settledAt: null })
    }
  } else {
    const s = settledColumns(totals)
    to = s.status
    Object.assign(set, s, { excludeFromAdminRunning: false })
    if (from === 'active' || from === 'void') Object.assign(set, { settledAt: args.settledAt, resultTransactionId: args.txId })
    // A settled round that a late payout, a resettlement or a rollback changes is settled again at
    // that moment (§3.5 closedAt); a repeated close with no change in amounts does not move it.
    else if (moved) set.settledAt = args.settledAt
    if (args.rollbackTxId) set.rollbackTransactionId = args.rollbackTxId
  }
  const settled = to === 'won' || to === 'lost'
  const book = roundBook(round)
  const roundId = round.gameRoundId ?? ''

  if (args.funding.profitOnly) {
    const profit = Math.max(totals.creditCents - totals.debitCents, 0)
    const delta = profit - book.profitPaidCents
    if (delta !== 0) {
      args.moves.push(...(await moveProfit(tx, {
        player: args.player, funding: args.funding, cents: delta, txId: args.txId, roundId, betId: round.id, bonusAwardId: round.bonusAwardId,
      })))
      book.profitPaidCents = profit
    }
  }

  if (!creditPlayer && args.funding.walletType !== 'referralBonus' && !args.funding.otp) {
    // What the round counts toward bonus wagering now: its valid stake once settled, nothing once a rollback voided it,
    // unchanged while it is open. Each growth counts once under its own bet ref ('casino:pga:<round id>:<txId>'), only
    // toward cards activated before the round was staked. A drop (a stake rolled back after settlement, a voided
    // round) takes every growth back off a card that is still active and counts the new figure once; a round counted
    // before 0027 has no rows, so nothing is taken back and nothing recounted (as before).
    const target = settled ? totals.validBetCents : to === 'void' ? 0 : book.wageredCents
    const count = (cents: number, part: string) =>
      updateBonusWagering(userId, tenant, cents / 100, 'casino', String(round.gameId), args.funding.walletType, tx, {
        placedAt: round.createdAt,
        betRef: casinoBetRef('pga', round.id, part),
      })
    if (target > book.wageredCents) {
      await count(target - book.wageredCents, args.txId)
    } else if (target < book.wageredCents) {
      const found = await reverseBonusWagering(tx, { userId, tenant, betRefPrefix: casinoBetRef('pga', round.id) + ':' })
      if (found > 0 && target > 0) await count(target, args.rollbackTxId ?? args.txId)
    }
    book.wageredCents = target
  }

  if (!creditPlayer) {
    // The loss the bet row shows (valid basis), the same figure GW's GGR and commission read.
    const net = settled ? Math.min(totals.validWinCents - totals.validBetCents, 0) : 0
    if (net !== book.referralNetCents) {
      if (book.referralTag) queueReferralReversal(args.afterCommit, { tenant, userId, betId: book.referralTag })
      book.referralTag = null
      if (net < 0) {
        book.referralGen += 1
        book.referralTag = book.referralGen === 1 ? round.id : `${round.id}:${book.referralGen}`
        queueReferralSettlement(args.afterCommit, { tenant, userId, currency: round.currency ?? currency, betId: book.referralTag, netRevenue: net / 100 })
      }
      book.referralNetCents = net
    }
  }

  set.metadata = {
    ...roundMeta(round),
    ...(args.extraMeta ?? {}),
    pgaDebitCents: totals.debitCents,
    pgaCreditCents: totals.creditCents,
    pgaValidBetCents: totals.validBetCents,
    pgaValidWinCents: totals.validWinCents,
    pgaProfitPaidCents: book.profitPaidCents,
    pgaWageredCents: book.wageredCents,
    pgaReferralNetCents: book.referralNetCents,
    pgaReferralTag: book.referralTag,
    pgaReferralGen: book.referralGen,
    pgaLastTxId: args.txId,
  }
  await updatePgaRoundBet(tx, round.id, set as Partial<CasinoBetRow>)
  if (!(from === 'active' || from === 'void') && from !== to) {
    console.log(`${LOG_PREFIX} settled round changed`, { userId, roundId, txId: args.txId, from, to })
  }
  return { from, to }
}

/* ── the receipt runner ── */

/**
 * One callback = one database transaction:
 *  1. lock the txId and look for its stored answer; a repeat replays it and changes nothing;
 *  2. run the booking inside a savepoint; a refusal found after a write (PgaDecline) rolls the
 *     savepoint back and is stored like any other answer;
 *  3. store the answer row, then commit.
 * An unexpected error rolls everything back (nothing booked, nothing stored) and answers
 * RETRYABLE_ERROR, so PGA's retry with the same txId is judged afresh. The work queued for after
 * the commit (referral) runs in order, one job at a time: a reversal must land before the
 * settlement that replaces it.
 */
async function runPgaCallback(
  operation: 'transaction' | 'rollback',
  txId: string,
  base: Omit<PgaTransactionInsert, 'operation' | 'txId' | 'code'>,
  work: (tx: Tx, afterCommit: AfterCommit) => Promise<Outcome>
): Promise<PgaWalletResponse> {
  const afterCommit: AfterCommit = []
  const response = await db.transaction(async (outer) => {
    const tx = outer as unknown as Tx
    // PGA waits 5 s (§4). A callback that cannot get its locks in time fails (RETRYABLE_ERROR, nothing
    // booked) instead of booking a stake after PGA has already told the provider it failed.
    await tx.execute(sql`SET LOCAL lock_timeout = '3s'`)
    await lockPgaKey(tx, `${operation}:${txId}`)
    const prior = await findPgaTransaction(tx, operation, txId)
    if (prior) {
      if (prior.playerId !== base.playerId) {
        console.warn(`${LOG_PREFIX} ${operation} replay for another playerId`, { txId, stored: prior.playerId, sent: base.playerId })
      }
      console.log(`${LOG_PREFIX} ${operation} replay`, { txId, code: prior.code })
      return replay(prior)
    }
    let outcome: Outcome
    const jobs: AfterCommit = []
    try {
      outcome = await tx.transaction(async (sp) => work(sp as unknown as Tx, jobs))
      afterCommit.push(...jobs)
    } catch (err) {
      if (!(err instanceof PgaDecline)) throw err
      const balanceCents = err.balanceOf ? await readBalanceCents(tx, err.balanceOf) : null
      outcome = {
        code: err.code,
        message: err.message,
        balanceCents,
        currency: err.balanceOf?.currency,
        row: err.balanceOf ? { userId: err.balanceOf.userId, tenant: err.balanceOf.tenant, walletType: err.balanceOf.walletType } : undefined,
      }
    }
    const currency = outcome.currency ?? base.currency ?? null
    await insertPgaTransaction(tx, {
      ...base,
      ...(outcome.row ?? {}),
      operation,
      txId,
      code: outcome.code,
      message: outcome.code === 'OK' ? null : (outcome.message ?? null),
      balance: outcome.balanceCents != null ? rupees(outcome.balanceCents) : null,
      currency,
    })
    return toResponse(outcome.code, outcome.balanceCents, currency, outcome.message)
  })
  if (afterCommit.length) {
    setImmediate(() => {
      void (async () => {
        for (const job of afterCommit) {
          try {
            await job()
          } catch {}
        }
      })()
    })
  }
  return response
}

/* ═══════════════ §4.1 /balance ═══════════════ */

/** Read-only: works for a blocked player too (the gates apply to stakes, not to reading a balance). */
export async function handlePgaBalance(body: PgaBalanceBody): Promise<PgaWalletResponse> {
  const user = await loadPlayer(db, body.playerId)
  if (!user) return toResponse('PLAYER_NOT_FOUND', null, null, 'Unknown player')
  const currency = await getWhitelabelCurrency(user.tenant)
  if (currencyMismatch(body.currency, currency)) {
    return toResponse('VALIDATION_ERROR', null, null, `Currency ${body.currency} is not the player's wallet currency (${currency})`)
  }
  const session = await findPgaSession(user.id, body.sessionId, body.gameCode, db)
  const walletType = casinoWalletTypeFor(isCreditPlayer(user.playerType), session?.walletType)
  const balance = await readBalanceCents(db, { userId: user.id, tenant: user.tenant, currency, walletType })
  return toResponse('OK', balance, currency)
}

/* ═══════════════ §4.2 /transaction ═══════════════ */

export async function handlePgaTransaction(body: PgaTransactionBody): Promise<PgaWalletResponse> {
  const debitCents = body.debit?.amount ?? null
  const creditCents = body.credit?.amount ?? null
  // §4.2 "stats: when absent, each figure equals the corresponding item amount". PGA's figures are
  // taken as this transaction's own (per transaction, like the items), and summed per round.
  const validBetCents = body.stats?.validBet ?? debitCents ?? 0
  const validWinCents = body.stats?.validWin ?? creditCents ?? 0

  const base: Omit<PgaTransactionInsert, 'operation' | 'txId' | 'code'> = {
    playerId: body.playerId,
    siteId: body.siteId,
    sessionId: body.sessionId,
    providerId: body.providerId,
    gameCode: body.gameCode,
    gameType: body.gameType,
    roundId: body.roundId,
    roundClosed: body.roundClosed,
    roundType: body.roundType,
    currency: body.currency,
    debitAmount: debitCents != null ? rupees(debitCents) : null,
    debitKind: body.debit?.kind ?? null,
    creditAmount: creditCents != null ? rupees(creditCents) : null,
    creditKind: body.credit?.kind ?? null,
    validBet: rupees(validBetCents),
    validWin: rupees(validWinCents),
    jackpotBet: body.jackpotBet != null ? rupees(body.jackpotBet) : null,
    jackpotWin: body.jackpotWin != null ? rupees(body.jackpotWin) : null,
    refTxId: body.refTxId,
    replayUrl: body.replayUrl,
    transactionTime: body.transactionTime,
    traceId: body.traceId,
    attempt: body.attempt,
  }

  return runPgaCallback('transaction', body.txId, base, async (tx, afterCommit) => {
    const user = await loadPlayer(tx, body.playerId)
    if (!user) return { code: 'PLAYER_NOT_FOUND', message: 'Unknown player', balanceCents: null }
    const userId = user.id
    const tenant = user.tenant
    const currency = await getWhitelabelCurrency(tenant)
    if (currencyMismatch(body.currency, currency)) {
      return { code: 'VALIDATION_ERROR', message: `Currency ${body.currency} is not the player's wallet currency (${currency})`, balanceCents: null, row: { userId, tenant } }
    }
    const roundId = body.roundId
    if (roundId) await lockPgaKey(tx, `round:${userId}:${roundId}`)

    const creditPlayer = isCreditPlayer(user.playerType)
    const player: PlayerCtx = { userId, tenant, currency, creditPlayer }
    const session = await findPgaSession(userId, body.sessionId, body.gameCode, tx)
    let round = roundId ? await findPgaRoundBet(tx, userId, roundId) : null
    // A round plays from the wallet it started on (else the launch's); money outside a round is cash.
    const walletType: CasinoWalletType = roundId ? casinoWalletTypeFor(creditPlayer, round?.walletType ?? session?.walletType) : 'cash'
    const target: BalanceTarget = { userId, tenant, currency, walletType }
    const refuse = async (code: PgaWalletCode, message: string): Promise<Outcome> => ({
      code,
      message,
      balanceCents: await readBalanceCents(tx, target),
      currency,
      row: { userId, tenant, walletType },
    })

    const moves: PgaMove[] = []
    const game = roundId ? await resolveGame(tx, body.gameCode, round, session) : null

    // 1. A stake: a debit that takes money. The only item that may be refused (§4.2 rules 4-6). A
    //    0.00 debit (a free spin, a feature round) takes nothing and passes no gate.
    if (debitCents != null && debitCents > 0) {
      const refusal = await playRefusal(tx, user)
      if (refusal) {
        // GW has stopped this player betting: block them at PGA too (§3.9), after the commit, so the
        // game they have open ends there; their next launch that GW allows restores them.
        afterCommit.push(async () => {
          await blockPgaPlayer(userId, refusal)
        })
        return refuse('SESSION_EXPIRED', refusal)
      }
      if (roundId) {
        if (!game) return refuse('VALIDATION_ERROR', `Unknown game ${body.gameCode ?? '(none)'}`)
        const settings = await getCasinoBetSettings(tenant, game.id, String(userId), tx)
        if (settings?.minStake != null && debitCents < Math.round(settings.minStake * 100)) return refuse('BET_LIMIT_EXCEEDED', 'Stake below the game minimum')
        if (settings?.maxStake != null && debitCents > Math.round(settings.maxStake * 100)) return refuse('BET_LIMIT_EXCEEDED', 'Stake above the game maximum')
        const gameRefusal = await checkCasinoGameAccess(tx, { tenant, userId, gameId: game.id, settings })
        if (gameRefusal) return refuse(pgaGameAccessCode(gameRefusal), gameRefusal.message)
      }
      const wallet = await ensureWalletWithExecutor(tx, userId, tenant, currency)
      if (roundId) {
        const limit = await stakeLimitRefusal(tx, { userId, tenant, amount: debitCents / 100, roundId, exposure: Number(wallet.exposure ?? 0) })
        if (limit) return refuse('BET_LIMIT_EXCEEDED', limit)
      }
      if (debitCents > walletCents(wallet, walletType)) return refuse('INSUFFICIENT_FUNDS', 'Not enough funds for the debit')
      try {
        await debitWalletForCasino(tx, userId, tenant, debitCents / 100, walletType, {
          type: 'casino_bet',
          transactionId: body.txId,
          roundId: roundId ?? '',
          provider: PGA_PROVIDER_KEY,
          kind: body.debit?.kind ?? undefined,
        }, currency)
      } catch (err) {
        // The check above read without the row lock; this is the re-check under it.
        if (err instanceof Error && /^Insufficient balance for casino debit/.test(err.message)) {
          throw new PgaDecline('INSUFFICIENT_FUNDS', 'Not enough funds for the debit', target)
        }
        throw err
      }
      moves.push({ wallet: walletType, cents: -debitCents })
    }

    // 2. The round row: created on the first money (or turnover) of the round.
    const touchesRound = debitCents != null || creditCents != null || validBetCents > 0 || validWinCents > 0
    if (roundId && !round && touchesRound) {
      if (game) {
        const bonusAwardId = walletType === 'bonus' ? await getActiveCasinoBonusAwardId(userId, tenant, tx) : null
        round = await createCasinoBet({
          tenant,
          whitelabelId: tenant,
          userId,
          gameId: game.id,
          gameName: game.name,
          providerId: game.providerId,
          vendorId: game.vendorId,
          vendorName: game.vendorName,
          tableId: game.tableId,
          stake: '0',
          transactionId: body.txId,
          gameRoundId: roundId,
          walletType,
          bonusAwardId,
          currency,
          metadata: {
            pgaDebitCents: 0,
            pgaCreditCents: 0,
            pgaValidBetCents: 0,
            pgaValidWinCents: 0,
            pgaProviderId: body.providerId,
            pgaGameCode: body.gameCode,
            pgaRoundType: body.roundType,
            pgaSessionId: body.sessionId,
          },
        }, tx)
        if (body.sessionId) await updatePgaRoundBet(tx, round.id, { sessionId: body.sessionId.slice(0, 128) })
      } else {
        // No stake reaches here (a stake with no game was refused above): a credit or a 0.00 debit,
        // for a round we cannot attribute. A credit is still paid, to cash, below.
        console.warn(`${LOG_PREFIX} round with no game we list: no bet row`, { userId, txId: body.txId, roundId, gameCode: body.gameCode })
      }
    }
    const funding = round ? await roundFunding(tx, tenant, creditPlayer, round) : null

    // 3. Credit: a payout. Never refused (§4.2 rule 5). A profit-only round's profit is passed
    //    through by the round update below, from the round's totals.
    let bonusHeldMeta: Record<string, unknown> | undefined
    if (creditCents != null && creditCents > 0) {
      if (round && funding) {
        if (!funding.profitOnly) {
          let payCents = creditCents
          const bonusRound = funding.walletType === 'bonus'
          let heldCents = bonusRound ? bonusHeldCents(round) : 0
          if (bonusRound) {
            // Never pay twice: after a rollback that did not claw a paid win back (its card had ended, completed
            // included), the round's credits pay only what the player does not already hold; a note records the rest.
            payCents = Math.min(creditCents, Math.max(roundTotals(round).creditCents + creditCents - heldCents, 0))
            if (creditCents > payCents) {
              await recordForfeitedBonusMoney(tx, {
                userId, tenant, bonusAwardId: round.bonusAwardId, amount: (creditCents - payCents) / 100, betRef: casinoBetRef('pga', round.id, body.txId),
                domain: 'casino', kind: 'win', reason: 'already_paid', awardId: round.bonusAwardId ?? null,
                meta: { transactionId: body.txId, roundId: roundId ?? '', provider: PGA_PROVIDER_KEY },
              })
            }
          }
          if (payCents > 0) {
            // A bonus-wallet win whose card expired or was forfeited goes to no wallet, with a ledger note
            // (bonusLateWin.ts); it moved nothing, so it records no move and a rollback has nothing to take back.
            const { credited } = await creditCasinoPayout(tx, userId, tenant, payCents / 100, funding.walletType, { type: 'casino_win', transactionId: body.txId, roundId: roundId ?? '', provider: PGA_PROVIDER_KEY }, {
              betRef: casinoBetRef('pga', round.id, body.txId), bonusAwardId: round.bonusAwardId, placedAt: round.createdAt, kind: 'win', provider: PGA_PROVIDER_KEY,
            })
            if (credited) {
              moves.push({ wallet: funding.walletType, cents: payCents })
              heldCents += payCents
            }
          }
          if (bonusRound) bonusHeldMeta = { pgaBonusHeldCents: heldCents }
        }
      } else {
        // Non-settlement money (campaign payout, adjustment, a round we cannot attribute): cash, in full.
        await ensureWalletWithExecutor(tx, userId, tenant, currency)
        await creditWalletForCasino(tx, userId, tenant, creditCents / 100, 'cash', {
          type: 'casino_payup',
          transactionId: body.txId,
          roundId: roundId ?? '',
          provider: PGA_PROVIDER_KEY,
          kind: body.credit?.kind ?? undefined,
        })
        moves.push({ wallet: 'cash', cents: creditCents })
      }
    }

    // 4. Totals, settlement, the once-per-round work.
    if (round && funding) {
      const before = roundTotals(round)
      const after: RoundTotals = {
        debitCents: before.debitCents + (debitCents ?? 0),
        creditCents: before.creditCents + (creditCents ?? 0),
        validBetCents: before.validBetCents + validBetCents,
        validWinCents: before.validWinCents + validWinCents,
      }
      const changed = after.debitCents !== before.debitCents || after.creditCents !== before.creditCents ||
        after.validBetCents !== before.validBetCents || after.validWinCents !== before.validWinCents
      if (changed || (body.roundClosed && round.status === 'active')) {
        await updateRound(tx, round, after, {
          txId: body.txId,
          closing: body.roundClosed,
          settledAt: settledAtOf(body.transactionTime),
          extraMeta: body.replayUrl || bonusHeldMeta ? { ...(body.replayUrl ? { pgaReplayUrl: body.replayUrl } : {}), ...bonusHeldMeta } : undefined,
          player,
          funding,
          afterCommit,
          moves,
        })
      }
    }

    // The stake that empties an instant-OTP bonus wallet completes its award (as on GMAG / QTech).
    if (debitCents != null && debitCents > 0 && walletType === 'bonus' && funding?.otp && round?.bonusAwardId != null) {
      const w = await getWalletByUserIdWithExecutor(tx, userId, tenant)
      if (w && Number(w.bonus ?? 0) === 0) {
        await tx.update(bonusAwards).set({ status: 'completed', completedAt: new Date() }).where(eq(bonusAwards.id, round.bonusAwardId))
      }
    }

    console.log(`${LOG_PREFIX} transaction ok`, {
      userId, txId: body.txId, roundId, debit: debitCents, credit: creditCents, closed: body.roundClosed, walletType,
      kind: body.debit?.kind ?? body.credit?.kind ?? null,
    })
    return {
      code: 'OK',
      balanceCents: await readBalanceCents(tx, target),
      currency,
      row: { userId, tenant, walletType, casinoBetId: round?.id ?? null, moves: moves.length ? moves : null },
    }
  })
}

/* ═══════════════ §4.3 /rollback ═══════════════ */

function parseMoves(value: unknown): PgaMove[] {
  if (!Array.isArray(value)) return []
  return value.filter((m): m is PgaMove =>
    !!m && typeof m === 'object' && ['cash', 'bonus', 'referralBonus', 'referralBalance'].includes((m as PgaMove).wallet) && Number.isFinite((m as PgaMove).cents))
}

/**
 * Reverse the whole /transaction named by refTxId, by our own record of what it moved. An unknown
 * refTxId, a refused original and one already reversed (under another rollback txId) all answer OK
 * with the current balance and move nothing; an unknown refTxId is also recorded as a refused
 * transaction, so if that transaction arrives after its rollback it books nothing.
 */
export async function handlePgaRollback(body: PgaRollbackBody): Promise<PgaWalletResponse> {
  const base: Omit<PgaTransactionInsert, 'operation' | 'txId' | 'code'> = {
    playerId: body.playerId,
    siteId: body.siteId,
    providerId: body.providerId,
    currency: body.currency ?? null,
    refTxId: body.refTxId,
    reason: body.reason,
    transactionTime: body.transactionTime,
    traceId: body.traceId,
    attempt: body.attempt,
  }
  return runPgaCallback('rollback', body.txId, base, async (tx, afterCommit) => {
    // The same key the original /transaction holds: a rollback that overtakes it waits for it.
    await lockPgaKey(tx, `transaction:${body.refTxId}`)
    const original = await findPgaTransaction(tx, 'transaction', body.refTxId)

    const user = await loadPlayer(tx, original?.userId != null ? String(original.userId) : body.playerId)
    if (!user) return { code: 'PLAYER_NOT_FOUND', message: 'Unknown player', balanceCents: null }
    const userId = user.id
    const tenant = user.tenant
    const currency = await getWhitelabelCurrency(tenant)
    if (currencyMismatch(body.currency, currency)) {
      return { code: 'VALIDATION_ERROR', message: `Currency ${body.currency} is not the player's wallet currency (${currency})`, balanceCents: null, row: { userId, tenant } }
    }
    const creditPlayer = isCreditPlayer(user.playerType)

    if (!original || original.code !== 'OK' || original.rolledBackBy) {
      const session = await findPgaSession(userId, original?.sessionId ?? null, original?.gameCode ?? null, tx)
      const walletType = casinoWalletTypeFor(creditPlayer, original?.walletType ?? session?.walletType)
      if (!original) {
        // §4.3 lets a rollback arrive before its transaction (a bet that timed out): the txId is
        // taken now, as a refusal, so a late arrival replays it and books nothing.
        await insertPgaTransaction(tx, {
          operation: 'transaction',
          txId: body.refTxId,
          playerId: body.playerId,
          siteId: body.siteId,
          providerId: body.providerId,
          userId,
          tenant,
          currency,
          code: 'NON_RETRYABLE_ERROR',
          message: `Rolled back by ${body.txId} before it arrived`,
          rolledBackBy: body.txId,
        })
      }
      const why = !original ? 'unknown refTxId (recorded as rolled back)' : original.code !== 'OK' ? `original was refused (${original.code})` : `already rolled back by ${original.rolledBackBy}`
      console.log(`${LOG_PREFIX} rollback acknowledged, nothing to reverse`, { userId, txId: body.txId, refTxId: body.refTxId, why })
      return { code: 'OK', balanceCents: await readBalanceCents(tx, { userId, tenant, currency, walletType }), currency, row: { userId, tenant, walletType } }
    }
    if (original.playerId !== body.playerId) {
      return { code: 'VALIDATION_ERROR', message: 'refTxId belongs to another player', balanceCents: null, row: { userId, tenant } }
    }

    const walletType = casinoWalletTypeFor(creditPlayer, original.walletType)
    if (original.roundId) await lockPgaKey(tx, `round:${userId}:${original.roundId}`)
    // The round row the transaction booked into; none when it booked no round (money outside a
    // round, a game we do not list), and then no round's totals are touched.
    const round = original.casinoBetId ? await findPgaBetById(tx, userId, original.casinoBetId) : null
    const funding = round ? await roundFunding(tx, tenant, creditPlayer, round) : null

    // Reverse each movement, last first. A stake comes back; a paid win is taken back, floor-free.
    // A profit-only round's profit is not reversed move by move: it is re-trued below.
    const reversed: PgaMove[] = []
    let stakeKeptCents = 0
    const originalMoves = parseMoves(original.moves).reverse()
    // Bonus-wallet money of the card that funded the round (owner 2026-12-12): a stake coming back goes into no wallet
    // when that card expired or was forfeited (a ledger note records it, and the stake stays in the round as an
    // instant-OTP one does); a win it paid is not clawed back once the card has ended, completed included (the money
    // went with the card). A round with no identifiable card is reversed as before. The wallet row is locked before
    // the card is read.
    const bonusMoves = !funding?.otp && originalMoves.some((move) => move.wallet === 'bonus' && !move.profit)
    let bonusCard: BonusCardOfBet | null = null
    if (bonusMoves) {
      await lockPlayerWallet(tx, userId, tenant)
      bonusCard = await bonusCardOfBet(tx, { userId, tenant, bonusAwardId: round?.bonusAwardId ?? null, placedAt: round?.createdAt ?? null })
    }
    // What the round's bonus wins still hold after this rollback: a win clawed back leaves it, one kept stays in it.
    let heldCents = round && funding?.walletType === 'bonus' && !funding.profitOnly ? bonusHeldCents(round) : null
    for (const move of originalMoves) {
      if (move.profit && round) continue
      if (move.cents < 0 && move.wallet === 'bonus' && funding?.otp) {
        // GW's rule on GMAG and QTech: an instant-OTP bonus stake is not returned to the bonus wallet.
        stakeKeptCents += -move.cents
        console.warn(`${LOG_PREFIX} rollback: instant-OTP bonus stake not returned (GW rule)`, { userId, txId: body.txId, refTxId: body.refTxId, cents: move.cents })
        continue
      }
      if (move.wallet === 'bonus' && move.cents < 0 && cardForfeitsBonusMoney(bonusCard)) {
        stakeKeptCents += -move.cents
        await recordForfeitedBonusMoney(tx, {
          userId, tenant, bonusAwardId: round?.bonusAwardId ?? null, amount: -move.cents / 100,
          betRef: round ? casinoBetRef('pga', round.id, original.txId) : `casino:pga:${original.txId}`, domain: 'casino', kind: 'refund',
          meta: { transactionId: original.txId, rollbackTransactionId: body.txId, roundId: original.roundId ?? '', provider: PGA_PROVIDER_KEY },
          awardId: bonusCard!.awardId,
        })
        console.warn(`${LOG_PREFIX} rollback: bonus card ${bonusCard!.status}, stake not returned`, { userId, txId: body.txId, refTxId: body.refTxId, cents: move.cents })
        continue
      }
      if (move.wallet === 'bonus' && move.cents > 0 && cardHasEnded(bonusCard)) {
        console.warn(`${LOG_PREFIX} rollback: bonus card ${bonusCard!.status}, paid win not clawed back`, { userId, txId: body.txId, refTxId: body.refTxId, cents: move.cents })
        continue
      }
      await reversePgaWalletMove(tx, {
        userId, tenant, currency, wallet: move.wallet, cents: -move.cents,
        meta: { transactionId: original.txId, rollbackTransactionId: body.txId, roundId: original.roundId ?? '', provider: PGA_PROVIDER_KEY, reason: body.reason },
      })
      reversed.push({ wallet: move.wallet, cents: -move.cents })
      if (heldCents != null && move.wallet === 'bonus' && move.cents > 0) heldCents = Math.max(heldCents - move.cents, 0)
    }

    // The round's funds and turnover are reversed together (§4.3); a stake that stays taken stays
    // in the round.
    if (round && funding) {
      const before = roundTotals(round)
      const after: RoundTotals = {
        debitCents: before.debitCents - (cents(original.debitAmount) - stakeKeptCents),
        creditCents: before.creditCents - cents(original.creditAmount),
        validBetCents: before.validBetCents - cents(original.validBet),
        validWinCents: before.validWinCents - cents(original.validWin),
      }
      await updateRound(tx, round, after, {
        txId: body.txId,
        closing: false,
        rollbackTxId: body.txId,
        settledAt: settledAtOf(body.transactionTime),
        extraMeta: heldCents != null ? { pgaBonusHeldCents: heldCents } : undefined,
        player: { userId, tenant, currency, creditPlayer },
        funding,
        afterCommit,
        moves: reversed,
      })
    }

    if (!(await markPgaRolledBack(tx, original.txId, body.txId))) {
      // Under the refTxId lock this cannot happen; never reverse twice.
      throw new Error(`PGA rollback ${body.txId}: ${original.txId} was claimed by another rollback`)
    }
    console.log(`${LOG_PREFIX} rollback ok`, { userId, txId: body.txId, refTxId: body.refTxId, reversed })
    return {
      code: 'OK',
      balanceCents: await readBalanceCents(tx, { userId, tenant, currency, walletType }),
      currency,
      row: { userId, tenant, walletType, casinoBetId: round?.id ?? null, roundId: original.roundId, moves: reversed.length ? reversed : null },
    }
  })
}
