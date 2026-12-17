/**
 * The dashboard demo data for the demo whitelabel "Demo Club", as plain rows: from 2026-12-06 (IST) up to `now`,
 * approved deposits and completed withdrawals with a weekday rhythm and an evening peak, a few pending ones for
 * the "needs you now" queue, daily sign-ups (a third of them deposit), settled casino rounds, settled sports bets
 * and a few big winners. Pure and deterministic: the same `now`, seed, players and sports picks give the same plan.
 *
 * Money is simulated here from an empty wallet, so a wallet never goes negative whatever it held before: a
 * player only withdraws or stakes what the plan itself deposited or won. `moves` is the time-ordered list of wallet
 * movements the seed script turns into ledger rows. No Matka (none exist locally) and no agents.
 * shortcut: the regular rows are fixed per slot, but the pending ones hang on the half hour of `now`, so a rerun
 * in a later half hour adds a fresh set of pending rows; the sports bets move no wallet money (like seedSportsDemo).
 */
import { createHash } from 'node:crypto'

export const MIN = 60_000
export const HOUR = 60 * MIN
export const DAY = 24 * HOUR
export const IST_OFFSET = 5.5 * HOUR
export const FIRST_DAY = Date.UTC(2026, 11, 6) - IST_OFFSET // IST midnight of 2026-12-06
export const USD_RATE = 83

export type Method = 'UPI' | 'BANK_TRANSFER' | 'CRYPTO'
/** A player: `u<id>` for an existing one, `n<day>_<i>` for a sign-up of this plan. */
export type UserRef = string

export interface SportsPick { sportId: string; leagueId: string; eventId: string; marketId: string; runnerId: string; selectionId: string }
export interface DemoSignup { key: string; ref: UserRef; createdAt: number }
export interface DemoDeposit { key: string; ref: UserRef; amount: number; method: Method; createdAt: number; reviewedAt: number | null; status: 'APPROVED' | 'PENDING' }
export interface DemoWithdrawal { key: string; ref: UserRef; amount: number; createdAt: number; reviewedAt: number | null; status: 'COMPLETED' | 'PENDING' }
export interface DemoCasinoBet { key: string; ref: UserRef; gameId: number; gameName: string; vendorId: number; vendorName: string; stake: number; payout: number; createdAt: number; settledAt: number }
export interface DemoSportsBet {
  key: string; ref: UserRef; pick: SportsPick; side: 'back' | 'lay'; price: number; stake: number; liability: number
  status: 'won' | 'lost' | 'matched'; pl: number | null; createdAt: number; settledAt: number | null
}
/** One wallet movement. `amount` is signed (cash in the wallet), `entity` the key of the row it belongs to. */
export interface DemoMove { at: number; ref: UserRef; kind: 'deposit' | 'withdrawal_pending' | 'withdrawal_completed' | 'casino_bet' | 'casino_win'; amount: number; entity: string }
export interface DashboardDemoPlan {
  signups: DemoSignup[]; deposits: DemoDeposit[]; withdrawals: DemoWithdrawal[]
  casino: DemoCasinoBet[]; sports: DemoSportsBet[]; moves: DemoMove[]
}

/** A uuid fixed by its name. */
export function demoId(name: string): string {
  const h = createHash('md5').update(`demo-dashboard:${name}`).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`
}

const r2 = (x: number) => Math.round(x * 100) / 100

function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const seedOf = (seed: number, name: string) => (parseInt(createHash('md5').update(`${seed}:${name}`).digest('hex').slice(0, 8), 16)) >>> 0

type Rand = () => number
const between = (r: Rand, lo: number, hi: number) => lo + r() * (hi - lo)
const pickOf = <T>(r: Rand, list: readonly T[]): T => list[Math.floor(r() * list.length)]
function weighted<T>(r: Rand, list: ReadonlyArray<readonly [T, number]>): T {
  let x = r() * list.reduce((s, [, w]) => s + w, 0)
  for (const [v, w] of list) if ((x -= w) < 0) return v
  return list[list.length - 1][0]
}

/** Share of a day's traffic by IST hour: quiet at night, a peak from 19:00 to 23:00. */
const HOURS = [1, 0.6, 0.4, 0.3, 0.3, 0.4, 0.6, 1, 1.5, 2, 2.5, 3, 3, 3, 3, 3.2, 3.5, 4, 5, 7, 8, 8, 7, 4]
/** Sunday .. Saturday. */
const WEEKDAY = [1.2, 0.9, 0.9, 0.95, 1.0, 1.15, 1.35]
const hourOf = (r: Rand) => weighted(r, HOURS.map((w, h) => [h, w] as const))

const GAMES = [
  { id: 9, name: 'Demo Lucky Fruits', vendorId: 3, vendor: 'Demo Slots Studio' }, { id: 10, name: 'Demo Golden Pharaoh', vendorId: 3, vendor: 'Demo Slots Studio' },
  { id: 11, name: 'Demo Crash Rocket', vendorId: 3, vendor: 'Demo Slots Studio' }, { id: 12, name: 'Demo Wild Dragon', vendorId: 3, vendor: 'Demo Slots Studio' },
  { id: 13, name: 'Demo Andar Bahar', vendorId: 4, vendor: 'Demo Live Tables' }, { id: 14, name: 'Demo Teen Patti', vendorId: 4, vendor: 'Demo Live Tables' },
  { id: 15, name: 'Demo Roulette', vendorId: 4, vendor: 'Demo Live Tables' }, { id: 16, name: 'Demo Baccarat', vendorId: 4, vendor: 'Demo Live Tables' },
]
const METHODS: ReadonlyArray<readonly [Method, number]> = [['UPI', 0.6], ['BANK_TRANSFER', 0.3], ['CRYPTO', 0.1]]
/** A casino win multiplier; the mean is 2.75, so a win chance of 0.93 / 2.75 gives a 7 % hold. */
const MULTS: ReadonlyArray<readonly [number, number]> = [[1.5, 0.3], [2, 0.35], [3, 0.2], [5, 0.1], [10, 0.05]]
const WIN_CHANCE = 0.93 / 2.75

/** An INR deposit: mostly 500-10,000, some up to 50,000 and a few larger. */
function depositAmount(r: Rand, small = false): number {
  const tier = small ? 0 : weighted(r, [[0, 0.5], [1, 0.35], [2, 0.13], [3, 0.02]] as const)
  const [lo, hi] = [[500, 2000], [2000, 10000], [10000, 50000], [50000, 150000]][tier]
  return Math.round(between(r, lo, hi) / 100) * 100
}
const withdrawalAmount = (r: Rand) => {
  const [lo, hi] = weighted(r, [[[500, 2000], 0.5], [[2000, 10000], 0.4], [[10000, 40000], 0.1]] as const)
  return Math.round(between(r, lo, hi) / 100) * 100
}

type SlotKind = 'signup' | 'first' | 'dep' | 'wd' | 'bet' | 'big' | 'sports' | 'pdep' | 'pwd'
interface Slot { t: number; kind: SlotKind; key: string; ref?: UserRef; amount?: number }

/** Every slot of one IST day, whatever `now` is: the counts and times come from the day's own random stream. */
function daySlots(seed: number, day: number): Slot[] {
  const r = rng(seedOf(seed, `day${day}`))
  const start = FIRST_DAY + day * DAY
  const factor = WEEKDAY[new Date(start + IST_OFFSET).getUTCDay()] * between(r, 0.9, 1.1)
  const at = () => start + hourOf(r) * HOUR + r() * HOUR
  const slots: Slot[] = []
  const add = (kind: SlotKind, n: number, prefix = kind as string) => {
    for (let i = 0; i < n; i++) slots.push({ t: at(), kind, key: `d${day}-${prefix}-${i}` })
  }
  const signups = 5 + Math.floor(r() * 6)
  for (let i = 0; i < signups; i++) {
    const t = at()
    const ref = `n${day}_${i}`
    slots.push({ t, kind: 'signup', key: `d${day}-signup-${i}`, ref })
    if (r() < 0.35) slots.push({ t: t + between(r, 10, 90) * MIN, kind: 'first', key: `d${day}-first-${i}`, ref, amount: depositAmount(r, true) })
  }
  add('dep', Math.round(28 * factor))
  add('wd', Math.round(14 * factor))
  add('bet', Math.round(330 * factor))
  add('sports', Math.round(50 * factor))
  return slots
}

/** The plan: slots in time order, each applied to simulated player balances (never below zero). */
export function planDashboardDemo(now: number, seed: number, players: Array<{ id: number }>, picks: SportsPick[]): DashboardDemoPlan {
  const lastDay = Math.floor((now + IST_OFFSET - (FIRST_DAY + IST_OFFSET)) / DAY)
  const slots: Slot[] = []
  for (let d = 0; d <= lastDay; d++) slots.push(...daySlots(seed, d))
  // A couple of big winners a week: casino rounds (and big sports wins below) on fixed days.
  for (let d = 1; d <= lastDay; d += 3) slots.push({ t: FIRST_DAY + d * DAY + (14 + (d % 5)) * HOUR, kind: 'big', key: `d${d}-big-0` })
  // The queue: 6-10 requests created 5 minutes to 2.5 hours before the half hour `now` falls in.
  const anchor = Math.floor(now / (30 * MIN)) * 30 * MIN
  const rq = rng(seedOf(seed, `pending${anchor}`))
  const nPending = 6 + Math.floor(rq() * 5)
  for (let i = 0; i < nPending; i++) slots.push({ t: anchor - between(rq, 5, 150) * MIN, kind: i % 2 ? 'pwd' : 'pdep', key: `p${anchor}-${i}` })
  slots.sort((a, b) => a.t - b.t || (a.key < b.key ? -1 : 1))

  const out: DashboardDemoPlan = { signups: [], deposits: [], withdrawals: [], casino: [], sports: [], moves: [] }
  const bal = new Map<UserRef, number>()
  const busy = new Map<UserRef, number>()
  const pool: UserRef[] = players.map((p) => `u${p.id}`)
  const fresh: UserRef[] = []
  // Running hold per product: the win chance leans against it so the whole range lands near the 7 % / 6 % target.
  const held = { casino: { stake: 0, house: 0 }, sports: { stake: 0, house: 0 } }
  const lean = (h: { stake: number; house: number }, target: number) => (h.stake ? Math.max(-0.3, Math.min(0.3, 4 * (h.house / h.stake - target))) : 0)
  const move = (m: DemoMove) => { out.moves.push(m); bal.set(m.ref, r2((bal.get(m.ref) ?? 0) + m.amount)) }
  const anyUser = (r: Rand) => (fresh.length && r() < 0.25 ? pickOf(r, fresh) : pool[Math.floor(r() * r() * pool.length)])
  const withBalance = (r: Rand, min: number, t: number) => {
    for (let i = 0; i < 15; i++) {
      const ref = anyUser(r)
      if ((bal.get(ref) ?? 0) >= min && (busy.get(ref) ?? 0) <= t) return ref
    }
    return null
  }

  for (const s of slots) {
    if (s.t > now) continue
    const r = rng(seedOf(seed, s.key))
    if (s.kind === 'signup') { out.signups.push({ key: s.key, ref: s.ref!, createdAt: s.t }); fresh.push(s.ref!); pool.push(s.ref!) }
    else if (s.kind === 'first' || s.kind === 'dep') {
      const ref = s.kind === 'first' ? s.ref! : anyUser(r)
      const amount = s.amount ?? depositAmount(r)
      out.deposits.push({ key: s.key, ref, amount, method: weighted(r, METHODS), createdAt: s.t - between(r, 5, 40) * MIN, reviewedAt: s.t, status: 'APPROVED' })
      move({ at: s.t, ref, kind: 'deposit', amount, entity: s.key })
    } else if (s.kind === 'pdep') {
      out.deposits.push({ key: s.key, ref: anyUser(r), amount: depositAmount(r), method: weighted(r, METHODS), createdAt: s.t, reviewedAt: null, status: 'PENDING' })
    } else if (s.kind === 'wd' || s.kind === 'pwd') {
      const ref = withBalance(r, 500, s.t)
      if (!ref) continue
      const amount = Math.min(withdrawalAmount(r), Math.floor((bal.get(ref) ?? 0) / 100) * 100)
      const reviewedAt = s.kind === 'wd' ? s.t + between(r, 10, 90) * MIN : null
      if (reviewedAt !== null && reviewedAt > now) continue // the queue shows the recent ones
      out.withdrawals.push({ key: s.key, ref, amount, createdAt: s.t, reviewedAt, status: reviewedAt === null ? 'PENDING' : 'COMPLETED' })
      move({ at: s.t, ref, kind: 'withdrawal_pending', amount: -amount, entity: s.key })
      if (reviewedAt !== null) move({ at: reviewedAt, ref, kind: 'withdrawal_completed', amount: 0, entity: s.key })
    } else if (s.kind === 'bet' || s.kind === 'big') {
      const big = s.kind === 'big'
      const ref = withBalance(r, big ? 1500 : 167, s.t)
      if (!ref) continue
      const cap = Math.floor(((bal.get(ref) ?? 0) * 0.6) / 10) * 10
      const stake = big ? Math.round(between(r, 1000, 1500) / 100) * 100 : Math.min(pickOf(r, [100, 100, 200, 300, 500, 500, 1000, 1000, 2000]), cap)
      const settledAt = s.t + between(r, 2, 4) * MIN
      if (settledAt > now) continue
      const won = big || r() < WIN_CHANCE * (1 + lean(held.casino, 0.07))
      const payout = won ? r2(stake * (big ? between(r, 8, 10) : weighted(r, MULTS))) : 0
      const g = pickOf(r, GAMES)
      out.casino.push({ key: s.key, ref, gameId: g.id, gameName: g.name, vendorId: g.vendorId, vendorName: g.vendor, stake, payout, createdAt: s.t, settledAt })
      busy.set(ref, settledAt)
      held.casino.stake += stake
      held.casino.house += stake - payout
      move({ at: s.t, ref, kind: 'casino_bet', amount: -stake, entity: s.key })
      if (won) move({ at: settledAt, ref, kind: 'casino_win', amount: payout, entity: s.key })
    } else if (s.kind === 'sports' && picks.length) {
      const pick = pickOf(r, picks)
      const side = r() < 0.65 ? 'back' : 'lay'
      const price = r2(between(r, 1.4, 4))
      const stake = Math.round(between(r, 200, 3000) / 50) * 50
      const liability = side === 'back' ? stake : r2(stake * (price - 1))
      // Fair chance of the selection winning is 1 / price; the house keeps a 6 % margin on either side.
      const q = Math.min(0.95, ((side === 'back' ? 0.94 : 1.06) / price) * (1 + (side === 'back' ? 1 : -1) * lean(held.sports, 0.06)))
      const settledAt = s.t + between(r, 30, 240) * MIN
      const open = settledAt > now
      const selectionWins = r() < q
      const won = side === 'back' ? selectionWins : !selectionWins
      const pl = open ? null : won ? (side === 'back' ? r2(stake * (price - 1)) : stake) : -liability
      if (pl !== null) { held.sports.stake += liability; held.sports.house -= pl }
      out.sports.push({ key: s.key, ref: anyUser(r), pick, side, price, stake, liability, status: open ? 'matched' : won ? 'won' : 'lost', pl, createdAt: s.t, settledAt: open ? null : settledAt })
    }
  }
  out.moves.sort((a, b) => a.at - b.at)
  return out
}
