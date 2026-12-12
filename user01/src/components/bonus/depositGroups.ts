/**
 * One bonus card per deposit (owner 2026-12-12). A deposit can award several bonus cards; the player takes one and
 * the backend forfeits the rest. bonusData marks each card with the deposit that created it (`depositRef`, such as
 * 'dr:123' or 'wlp:45'); a card with no depositRef (signup, code, referral ...) belongs to no deposit. The Available
 * tab lists the deposit groups, newest first, and keeps the other cards as plain cards. Pure: tests/bonus-deposit-groups.
 */

export type DepositGroupInput = {
  id: string
  depositRef?: string | null
  depositAmount?: number | null
  currency?: string | null
  awardedAt?: string | null
  createdAt?: string | null
}

export type DepositGroup<T> = {
  ref: string
  /** The deposit amount the cards carry; null when none of them has one. */
  depositAmount: number | null
  currency?: string
  /** The earliest awarded (else created) time in the group, as ISO; null when no card has a usable date. */
  date: string | null
  bonuses: T[]
}

function refOf(bonus: DepositGroupInput): string | null {
  const ref = typeof bonus.depositRef === 'string' ? bonus.depositRef.trim() : ''
  return ref || null
}

function timeOf(bonus: DepositGroupInput): number | null {
  for (const value of [bonus.awardedAt, bonus.createdAt]) {
    if (!value) continue
    const time = Date.parse(value)
    if (Number.isFinite(time)) return time
  }
  return null
}

export function groupBonusesByDeposit<T extends DepositGroupInput>(bonuses: readonly T[]): { deposits: DepositGroup<T>[]; others: T[] } {
  const byRef = new Map<string, { group: DepositGroup<T>; time: number | null; order: number }>()
  const others: T[] = []
  for (const bonus of bonuses) {
    const ref = refOf(bonus)
    if (!ref) {
      others.push(bonus)
      continue
    }
    let entry = byRef.get(ref)
    if (!entry) {
      entry = { group: { ref, depositAmount: null, date: null, bonuses: [] }, time: null, order: byRef.size }
      byRef.set(ref, entry)
    }
    entry.group.bonuses.push(bonus)
    if (entry.group.depositAmount == null && typeof bonus.depositAmount === 'number' && Number.isFinite(bonus.depositAmount) && bonus.depositAmount > 0) {
      // The amount is shown in its own card's currency.
      entry.group.depositAmount = bonus.depositAmount
      if (bonus.currency) entry.group.currency = bonus.currency
    }
    if (!entry.group.currency && bonus.currency) entry.group.currency = bonus.currency
    const time = timeOf(bonus)
    if (time != null && (entry.time == null || time < entry.time)) {
      entry.time = time
      entry.group.date = new Date(time).toISOString()
    }
  }
  const deposits = [...byRef.values()]
    .sort((a, b) => {
      if (a.time == null || b.time == null) return a.time == null && b.time == null ? a.order - b.order : a.time == null ? 1 : -1
      return b.time - a.time || a.order - b.order
    })
    .map(entry => entry.group)
  return { deposits, others }
}

/**
 * Deposits that already gave the player a bonus: one of their cards is active or completed. The server refuses the
 * rest of such a deposit's cards ('A bonus of this deposit was already taken'); in practice these are groups the
 * migration made ('legacy:...'), since a new claim cancels the siblings at once. Same rule as
 * shared/src/services/bonusDepositCards.ts, on the page's mapped statuses.
 */
export function takenDepositRefs(bonuses: readonly (DepositGroupInput & { status?: string | null })[]): Set<string> {
  const refs = new Set<string>()
  for (const bonus of bonuses) {
    const ref = refOf(bonus)
    if (ref && (bonus.status === 'active' || bonus.status === 'completed')) refs.add(ref)
  }
  return refs
}

/** The other cards from the same deposit as `bonus` (none when it came from no deposit). */
export function depositSiblings<T extends DepositGroupInput>(bonuses: readonly T[], bonus: T): T[] {
  const ref = refOf(bonus)
  if (!ref) return []
  return bonuses.filter(other => other.id !== bonus.id && refOf(other) === ref)
}

export function bonusOptionsLabel(count: number): string {
  return `${count} bonus ${count === 1 ? 'option' : 'options'}`
}

/** 'the other bonus' / 'the other 2 bonuses' (lower case; capitalise at a sentence start). */
export function otherBonusesPhrase(count: number): string {
  return count === 1 ? 'the other bonus' : `the other ${count} bonuses`
}

const sentenceStart = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`

/** The note above a deposit's cards; `count` is the number of cards in the group. */
export function depositChoiceNote(count: number): string {
  const others = count - 1
  if (others < 1) return 'Choose one bonus for this deposit.'
  return `Choose one bonus for this deposit. ${sentenceStart(otherBonusesPhrase(others))} will be forfeited.`
}

/** The confirm modals' warning about the chosen card's siblings (`also` when the active bonus is forfeited too). */
export function siblingsForfeitSentence(count: number, also = false): string {
  return `${sentenceStart(otherBonusesPhrase(count))} from this deposit will ${also ? 'also ' : ''}be forfeited.`
}

/**
 * True when the server rejected the query because it does not know `depositRef` yet (a user-backend from before
 * the field). graphqlRequest throws the first GraphQL message as an Error on HTTP 200; a validation failure comes
 * back as HTTP 400, which axios throws with the GraphQL errors in the response body.
 */
export function isMissingDepositRefField(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const messages: unknown[] = [(error as { message?: unknown }).message]
  const body = (error as { response?: { data?: { errors?: unknown } } }).response?.data
  if (Array.isArray(body?.errors)) for (const item of body.errors) messages.push((item as { message?: unknown })?.message)
  return messages.some(message => typeof message === 'string' && /cannot query field\W+depositRef\b/i.test(message))
}
