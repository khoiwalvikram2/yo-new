import { DateTime } from 'luxon'
import { db } from '@src/db/client.js'
import { casinoBets, depositRequests, matkaBets, sportsBets, users, wallets, withdrawalRequests } from '@shared/db/schema.js'
import { and, asc, eq, gte, inArray, sql } from 'drizzle-orm'

/** Today in the whitelabel's zone, [from, to); IST when it has none or an unknown one. */
export function paymentDayWindow(now: Date, tz?: string | null) {
  let start = DateTime.fromJSDate(now, { zone: tz?.trim() || 'Asia/Kolkata' }).startOf('day')
  if (!start.isValid) start = DateTime.fromJSDate(now, { zone: 'Asia/Kolkata' }).startOf('day')
  return { from: start.toJSDate(), to: start.plus({ days: 1 }).toJSDate() }
}

// Same characters as the SQL btrim below, so both sides agree on a key.
const UTR_EDGES = /^[ \t\r\n]+|[ \t\r\n]+$/g
const utrKeySql = sql`lower(btrim(${depositRequests.utr}, E' \\t\\r\\n'))`

export function utrKey(utr: string | null | undefined): string | null {
  return utr?.replace(UTR_EDGES, '').toLowerCase() || null
}

type UtrRow = { id: number; utr: string | null; status: string; createdAt: Date }
export type DepositUtrMatch = { id: string; status: string; createdAt: string }

/** Per page item: the other requests (not itself) with its UTR, newest first; [] when none or no UTR. */
export function groupUtrMatches(page: { id: string; utr: string | null }[], rows: UtrRow[]): Map<string, DepositUtrMatch[]> {
  const byKey = new Map<string, UtrRow[]>()
  for (const row of [...rows].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())) {
    const key = utrKey(row.utr)
    if (key) byKey.set(key, [...(byKey.get(key) ?? []), row])
  }
  return new Map(page.map(item => {
    const same = byKey.get(utrKey(item.utr) ?? '') ?? []
    return [item.id, same.filter(row => String(row.id) !== item.id)
      .map(row => ({ id: String(row.id), status: row.status, createdAt: row.createdAt.toISOString() }))]
  }))
}

/** One query for a whole page of deposits (gateway pay-in rows included: their txnRef is their UTR). */
export async function readUtrMatches(tenant: string, page: { id: string; utr: string | null }[]) {
  const keys = [...new Set(page.flatMap(item => utrKey(item.utr) ?? []))]
  const rows = keys.length
    ? await db.select({ id: depositRequests.id, utr: depositRequests.utr, status: depositRequests.status, createdAt: depositRequests.createdAt })
      .from(depositRequests)
      .where(and(eq(depositRequests.tenant, tenant), inArray(utrKeySql, keys)))
    : []
  return groupUtrMatches(page, rows)
}

export function reviewerDisplayName(u: { name: string | null; username: string | null; email: string | null; phone: string | null }) {
  return [u.name, u.username, u.email, u.phone].map(v => v?.trim()).find(Boolean) ?? null
}

/**
 * Display names of a page's reviewers, one query. Not tenant-filtered: the ids come from the tenant's own requests,
 * and a Super Admin who reviewed one lives under another tenant.
 */
export async function readReviewerNames(ids: (number | null | undefined)[]): Promise<Map<number, string>> {
  const unique = [...new Set(ids.filter((id): id is number => Number.isInteger(id)))]
  if (!unique.length) return new Map()
  const rows = await db.select({ id: users.id, name: users.name, username: users.username, email: users.email, phone: users.phone })
    .from(users).where(inArray(users.id, unique))
  return new Map(rows.flatMap(row => {
    const name = reviewerDisplayName(row)
    return name ? [[row.id, name] as [number, string]] : []
  }))
}

const DAY_MS = 86_400_000
const num = (v: unknown) => Number(v ?? 0)

/**
 * What a reviewer wants to know about the player behind a payment request; null when the player is not in the tenant.
 * Open bets count every product with an unsettled status: sports (matched, unmatched), casino (pending, active) and
 * matka (pending, active). PGA casino keeps sessions and transactions, not bets, so it is not counted.
 */
export async function readPaymentPlayerContext(userId: number, tenant: string, now = new Date()) {
  const [user] = await db.select({ id: users.id, createdAt: users.createdAt }).from(users)
    .where(and(eq(users.id, userId), eq(users.tenant, tenant))).limit(1)
  if (!user) return null
  const since = new Date(now.getTime() - 30 * DAY_MS)
  const count = sql<number>`count(*)::int`
  const [[wallet], [dep], [wd], [sb], [cb], [mb]] = await Promise.all([
    // A player's wallet is its lowest-id row for the tenant (see adjustWalletDb).
    db.select({ cash: wallets.cash }).from(wallets).where(and(eq(wallets.userId, userId), eq(wallets.tenant, tenant))).orderBy(asc(wallets.id)).limit(1),
    db.select({ total: sql<string>`coalesce(sum(${depositRequests.amount}), 0)` }).from(depositRequests).where(and(
      eq(depositRequests.tenant, tenant), eq(depositRequests.userId, userId), eq(depositRequests.status, 'APPROVED'),
      gte(sql`coalesce(${depositRequests.reviewedAt}, ${depositRequests.createdAt})`, since))),
    db.select({ total: sql<string>`coalesce(sum(${withdrawalRequests.amount}), 0)` }).from(withdrawalRequests).where(and(
      eq(withdrawalRequests.tenant, tenant), eq(withdrawalRequests.userId, userId), eq(withdrawalRequests.status, 'COMPLETED'),
      gte(sql`coalesce(${withdrawalRequests.reviewedAt}, ${withdrawalRequests.createdAt})`, since))),
    db.select({ n: count }).from(sportsBets).where(and(eq(sportsBets.tenant, tenant), eq(sportsBets.userId, userId), inArray(sportsBets.status, ['matched', 'unmatched']))),
    db.select({ n: count }).from(casinoBets).where(and(eq(casinoBets.tenant, tenant), eq(casinoBets.userId, userId), inArray(casinoBets.status, ['pending', 'active']))),
    db.select({ n: count }).from(matkaBets).where(and(eq(matkaBets.tenant, tenant), eq(matkaBets.userId, userId), inArray(matkaBets.status, ['pending', 'active']))),
  ])
  return {
    userId: String(user.id),
    balance: wallet ? num(wallet.cash) : null,
    deposited30d: num(dep?.total),
    withdrawn30d: num(wd?.total),
    openBets: num(sb?.n) + num(cb?.n) + num(mb?.n),
    joinedAt: user.createdAt.toISOString(),
  }
}
