/**
 * One bonus card per deposit (owner 2026-12-12). A deposit can award several bonus cards; the player takes one and
 * the backend forfeits the rest. bonusData marks each card with the deposit that created it (`depositRef`, such as
 * 'dr:123' or 'wlp:45'); a card with no depositRef (signup, code, referral ...) belongs to no deposit. The Bonus
 * History table (bonusHistoryRows.ts) has a row per deposit group, newest first, and a row per other card.
 * Pure: tests/bonus-deposit-groups.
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

/** A card's awarded (else created) time in ms; null when it has no usable date. */
export function timeOf(bonus: DepositGroupInput): number | null {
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

/** 'the other bonus' / 'the other 2 bonuses' (lower case; capitalise at a sentence start). */
export function otherBonusesPhrase(count: number): string {
  return count === 1 ? 'the other bonus' : `the other ${count} bonuses`
}

const sentenceStart = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`

/** The note above a deposit's cards in the View modal; `count` is the number of cards the player can still choose. */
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
 * The fields of `fields` that the server said it does not know, from a rejected query (a user-backend from before
 * depositRef or activatedAt). graphqlRequest throws the first GraphQL message as an Error on HTTP 200; a validation
 * failure comes back as HTTP 400, which axios throws with every GraphQL error in the response body.
 */
export function missingQueryFields(error: unknown, fields: readonly string[]): string[] {
  if (!error || typeof error !== 'object') return []
  const messages: unknown[] = [(error as { message?: unknown }).message]
  const body = (error as { response?: { data?: { errors?: unknown } } }).response?.data
  if (Array.isArray(body?.errors)) for (const item of body.errors) messages.push((item as { message?: unknown })?.message)
  return fields.filter(field => {
    const unknownField = new RegExp(`cannot query field\\W+${field}\\b`, 'i')
    return messages.some(message => typeof message === 'string' && unknownField.test(message))
  })
}
