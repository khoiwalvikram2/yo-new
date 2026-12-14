/**
 * Bonus History (client spec, owner 2026-12-12): /bonus is one table. A deposit's cards (one `depositRef`) make one row,
 * and every card no deposit created (signup, referral, code ...) makes its own; newest first. The player takes one card
 * per deposit, so a deposit row shows no bonus amount until a card is activated, then that card's amount and status.
 * Pure: tests/bonus-history-rows.
 */
import { groupBonusesByDeposit, timeOf, type DepositGroupInput } from './depositGroups'

/** A bonus card as the page keeps it; `status` is the server's (pending, active, completed, expired, cancelled). */
export type BonusCardInput = DepositGroupInput & {
  amount: number
  status: string
  /** When the player activated (or claimed) the card; absent from a user-backend from before the field. */
  activatedAt?: string | null
  /** When the card ended; for a cancelled card, when it was forfeited. */
  completedAt?: string | null
  expiresAt?: string | null
  type?: string | null
}

/**
 * Where a Roll Over card is wagered (owner 2026-12-12). 'bonus': the bonus wallet, as before. 'main': nothing goes to
 * the bonus wallet; the player wagers the card's wageringAmount (deposit x wagering, worked out by the server) from the
 * main wallet, then only the bonus amount is paid into the main wallet. Null, or a user-backend without the field,
 * means 'bonus'.
 */
export type WageringWallet = 'bonus' | 'main'

export function wageringWalletOf(value: unknown): WageringWallet {
  return typeof value === 'string' && value.trim().toLowerCase() === 'main' ? 'main' : 'bonus'
}

export function isRollOver(distributionType?: string | null): boolean {
  return distributionType === 'roll_over'
}

/** A Roll Over card wagered from the main wallet; the wallet means nothing for any other card. */
export function isMainWalletCard(card: { distributionType?: string | null; wageringWallet?: string | null }): boolean {
  return isRollOver(card.distributionType) && wageringWalletOf(card.wageringWallet) === 'main'
}

export type BonusStatus = 'available' | 'active' | 'awarded' | 'expired' | 'forfeited'

export const bonusStatusLabels: Record<BonusStatus, string> = {
  available: 'Available',
  active: 'Active',
  awarded: 'Awarded',
  expired: 'Expired',
  forfeited: 'Forfeited',
}

const bonusTypeLabels: Record<string, string> = {
  deposit: 'Deposit',
  signup: 'Sign Up',
  direct_freebet: 'Free Bet',
  direct_free_spin: 'Free Spin',
  direct_amount: 'Direct Amount',
  referral_deposit: 'Referral',
  deposit_match: 'Deposit Match',
  cashback_loss: 'Cashback',
  direct_event: 'Event',
  free_bet: 'Free Bet',
  free_spins: 'Free Spins',
  casino_credit: 'Casino Credit',
  loyalty: 'Loyalty',
  reload: 'Reload',
}

export function bonusTypeLabel(type?: string | null): string {
  if (!type) return 'Bonus'
  return bonusTypeLabels[type] || type
}

export type BonusHistoryRow<T> = {
  /** 'deposit:<ref>' or 'card:<id>'. */
  key: string
  /** The deposit the row's cards came from; null for a card no deposit created. */
  depositRef: string | null
  /** The earliest awarded (else created) time in the row, as ISO; null when no card has a usable date. */
  date: string | null
  typeLabel: string
  depositAmount: number | null
  currency?: string
  /** A deposit row: the activated card's amount, null until one is activated. Any other row: its card's amount. */
  bonusAmount: number | null
  status: BonusStatus
  /** The deposit's id ('dr:123' -> '123'); the card's id for a legacy group or a card from no deposit. */
  id: string
  cards: T[]
  /** A card of the row was activated: no other card of it can be taken. */
  taken: boolean
  /** The activated card (the active one first, then a completed one, then the latest activated). */
  chosen: T | null
}

const isPending = (card: BonusCardInput) => card.status === 'pending' || card.status === 'available'

/** The player took the card. Without activatedAt (an older user-backend) an active or completed card is the one taken. */
export function isActivated(card: BonusCardInput): boolean {
  return Boolean(card.activatedAt) || card.status === 'active' || card.status === 'completed' || card.status === 'claimed'
}

function isExpired(card: BonusCardInput, now: number): boolean {
  if (card.status === 'expired') return true
  if (!isPending(card) || !card.expiresAt) return false
  const time = Date.parse(card.expiresAt)
  return Number.isFinite(time) && time <= now
}

function statusOf(card: BonusCardInput, taken: boolean, now: number): BonusStatus {
  if (card.status === 'active') return 'active'
  if (card.status === 'completed' || card.status === 'claimed') return 'awarded'
  if (isExpired(card, now)) return 'expired'
  // A pending card of a deposit that already gave a bonus (a legacy group) cannot be taken any more.
  if (isPending(card)) return taken ? 'forfeited' : 'available'
  return 'forfeited'
}

/** One card's status inside its row. */
export function cardStatus<T extends BonusCardInput>(row: BonusHistoryRow<T>, card: T, now: number): BonusStatus {
  return statusOf(card, row.taken, now)
}

/**
 * When a forfeited card was forfeited, as ISO; null for any other card or when no time is known. A cancelled card's
 * completedAt is that time (the server stamps it, owner 2026-12-14). A pending card of a deposit whose other card was
 * taken (a legacy group) was forfeited when that card was activated.
 */
export function cardForfeitedAt<T extends BonusCardInput>(row: BonusHistoryRow<T>, card: T, now: number): string | null {
  if (cardStatus(row, card, now) !== 'forfeited') return null
  if (card.status === 'cancelled') return card.completedAt || null
  return isPending(card) ? row.chosen?.activatedAt || null : null
}

/** The card can be activated (or claimed): pending, not expired, and nothing of its deposit was taken yet. */
export function canActivateCard<T extends BonusCardInput>(row: BonusHistoryRow<T>, card: T, now: number): boolean {
  return cardStatus(row, card, now) === 'available'
}

/** The row's other cards that the server cancels when `card` is taken. */
export function openSiblingCount<T extends BonusCardInput>(row: BonusHistoryRow<T>, card: T, now: number): number {
  return row.cards.filter(other => other !== card && canActivateCard(row, other, now)).length
}

/** 'dr:123' -> '123', 'wlp:45' -> '45'; null for a legacy group ('legacy:<first card id>') or a ref with no id. */
export function depositIdFromRef(ref: string | null | undefined): string | null {
  const value = typeof ref === 'string' ? ref.trim() : ''
  if (!value) return null
  const colon = value.indexOf(':')
  if (colon < 0) return value
  if (value.slice(0, colon).trim().toLowerCase() === 'legacy') return null
  return value.slice(colon + 1).trim() || null
}

const statusRank = (card: BonusCardInput) => (card.status === 'active' ? 0 : card.status === 'completed' || card.status === 'claimed' ? 1 : 2)
const activatedTime = (card: BonusCardInput) => {
  const time = card.activatedAt ? Date.parse(card.activatedAt) : NaN
  return Number.isFinite(time) ? time : 0
}

function chosenCard<T extends BonusCardInput>(cards: readonly T[]): T | null {
  const taken = cards.filter(isActivated)
  if (taken.length === 0) return null
  return [...taken].sort((a, b) => statusRank(a) - statusRank(b) || activatedTime(b) - activatedTime(a))[0]
}

const numericId = (card: { id: string }) => (/^\d+$/.test(card.id) ? Number(card.id) : Number.POSITIVE_INFINITY)
const firstCard = <T extends { id: string }>(cards: readonly T[]): T => [...cards].sort((a, b) => numericId(a) - numericId(b))[0]

/**
 * The row's status. Once a card was activated the row follows that card (Active, Awarded, Expired, or Forfeited when
 * the player gave it up); before that it is Available while a card can be taken, else Expired, else Forfeited.
 */
function rowStatus<T extends BonusCardInput>(cards: readonly T[], chosen: T | null, now: number): BonusStatus {
  if (chosen) return statusOf(chosen, true, now)
  const statuses = cards.map(card => statusOf(card, false, now))
  if (statuses.includes('available')) return 'available'
  if (statuses.includes('expired')) return 'expired'
  return 'forfeited'
}

const positiveAmount = (value: number | null | undefined) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null)

export function buildBonusHistoryRows<T extends BonusCardInput>(cards: readonly T[], now: number): BonusHistoryRow<T>[] {
  const { deposits, others } = groupBonusesByDeposit(cards)
  const rows: { row: BonusHistoryRow<T>; time: number | null }[] = []
  for (const group of deposits) {
    const chosen = chosenCard(group.bonuses)
    rows.push({
      time: group.date ? Date.parse(group.date) : null,
      row: {
        key: `deposit:${group.ref}`,
        depositRef: group.ref,
        date: group.date,
        typeLabel: 'Deposit',
        depositAmount: group.depositAmount,
        currency: group.currency ?? chosen?.currency ?? undefined,
        bonusAmount: chosen ? chosen.amount : null,
        status: rowStatus(group.bonuses, chosen, now),
        id: depositIdFromRef(group.ref) ?? (chosen ?? firstCard(group.bonuses)).id,
        cards: group.bonuses,
        taken: chosen != null,
        chosen,
      },
    })
  }
  for (const card of others) {
    const time = timeOf(card)
    const chosen = isActivated(card) ? card : null
    rows.push({
      time,
      row: {
        key: `card:${card.id}`,
        depositRef: null,
        date: time != null ? new Date(time).toISOString() : null,
        typeLabel: bonusTypeLabel(card.type),
        depositAmount: positiveAmount(card.depositAmount),
        currency: card.currency ?? undefined,
        bonusAmount: card.amount,
        status: rowStatus([card], chosen, now),
        id: card.id,
        cards: [card],
        taken: chosen != null,
        chosen,
      },
    })
  }
  // Newest first; a row with no usable date goes last; ties keep their order (deposits before other cards).
  return rows
    .map((entry, order) => ({ ...entry, order }))
    .sort((a, b) => {
      if (a.time == null || b.time == null) return a.time == null && b.time == null ? a.order - b.order : a.time == null ? 1 : -1
      return b.time - a.time || a.order - b.order
    })
    .map(entry => entry.row)
}
