import { db } from '@src/db/client.js'
import { depositRequests, withdrawalRequests, userPayoutAccounts } from '@shared/db/schema.js'
import { and, eq, isNull, sql } from 'drizzle-orm'

const percent = (part: number, total: number) => total > 0 ? Math.round(part / total * 100) : 0
type Day = { from: Date; to: Date }
/** Reviewed within the day: reviewed_at, or updated_at for a row settled without one. */
const reviewedIn = (reviewedAt: unknown, updatedAt: unknown, day: Day) =>
  sql`coalesce(${reviewedAt}, ${updatedAt}) >= ${day.from.toISOString()} and coalesce(${reviewedAt}, ${updatedAt}) < ${day.to.toISOString()}`

/** Cards intentionally cover all statuses/dates for the effective tenant,
 * independently of the table's filters. Never hydrate proof URLs or people. */
export async function readDepositRequestStats(tenant: string, day: Day) {
  const today = reviewedIn(depositRequests.reviewedAt, depositRequests.updatedAt, day)
  const [row] = await db.select({
    totalRequests: sql<number>`count(*)::int`,
    pending: sql<number>`count(*) filter (where ${depositRequests.status} = 'PENDING')::int`,
    approved: sql<number>`count(*) filter (where ${depositRequests.status} = 'APPROVED')::int`,
    rejected: sql<number>`count(*) filter (where ${depositRequests.status} = 'REJECTED')::int`,
    totalAmount: sql<string>`coalesce(sum(${depositRequests.amount}) filter (where ${depositRequests.status} = 'APPROVED'), 0)`,
    pendingAmount: sql<string>`coalesce(sum(${depositRequests.amount}) filter (where ${depositRequests.status} = 'PENDING'), 0)`,
    doneToday: sql<number>`count(*) filter (where ${depositRequests.status} = 'APPROVED' and ${today})::int`,
    doneAmountToday: sql<string>`coalesce(sum(${depositRequests.amount}) filter (where ${depositRequests.status} = 'APPROVED' and ${today}), 0)`,
    failedToday: sql<number>`count(*) filter (where ${depositRequests.status} = 'REJECTED' and ${today})::int`,
  }).from(depositRequests).where(eq(depositRequests.tenant, tenant))
  const stats = { totalRequests: Number(row?.totalRequests ?? 0), pending: Number(row?.pending ?? 0), approved: Number(row?.approved ?? 0), rejected: Number(row?.rejected ?? 0), totalAmount: Number(row?.totalAmount ?? 0) }
  return {
    ...stats, approvalRate: percent(stats.approved, stats.totalRequests), rejectionRate: percent(stats.rejected, stats.totalRequests),
    pendingAmount: Number(row?.pendingAmount ?? 0),
    today: { done: Number(row?.doneToday ?? 0), doneAmount: Number(row?.doneAmountToday ?? 0), failed: Number(row?.failedToday ?? 0) },
  }
}

export async function readWithdrawalRequestStats(tenant: string, day: Day) {
  const today = reviewedIn(withdrawalRequests.reviewedAt, withdrawalRequests.updatedAt, day)
  const [row] = await db.select({
    totalRequests: sql<number>`count(*)::int`,
    pending: sql<number>`count(*) filter (where ${withdrawalRequests.status} = 'PENDING')::int`,
    processing: sql<number>`count(*) filter (where ${withdrawalRequests.status} = 'PROCESSING')::int`,
    completed: sql<number>`count(*) filter (where ${withdrawalRequests.status} = 'COMPLETED')::int`,
    failed: sql<number>`count(*) filter (where ${withdrawalRequests.status} = 'FAILED')::int`,
    totalAmount: sql<string>`coalesce(sum(${withdrawalRequests.amount}) filter (where ${withdrawalRequests.status} = 'COMPLETED'), 0)`,
    pendingAmount: sql<string>`coalesce(sum(${withdrawalRequests.amount}) filter (where ${withdrawalRequests.status} = 'PENDING'), 0)`,
    doneToday: sql<number>`count(*) filter (where ${withdrawalRequests.status} = 'COMPLETED' and ${today})::int`,
    doneAmountToday: sql<string>`coalesce(sum(${withdrawalRequests.amount}) filter (where ${withdrawalRequests.status} = 'COMPLETED' and ${today}), 0)`,
    failedToday: sql<number>`count(*) filter (where ${withdrawalRequests.status} = 'FAILED' and ${today})::int`,
  }).from(withdrawalRequests).where(eq(withdrawalRequests.tenant, tenant))
  const stats = { totalRequests: Number(row?.totalRequests ?? 0), pending: Number(row?.pending ?? 0), processing: Number(row?.processing ?? 0), completed: Number(row?.completed ?? 0), failed: Number(row?.failed ?? 0), totalAmount: Number(row?.totalAmount ?? 0) }
  return {
    ...stats, completionRate: percent(stats.completed, stats.totalRequests), failureRate: percent(stats.failed, stats.totalRequests),
    pendingAmount: Number(row?.pendingAmount ?? 0),
    today: { done: Number(row?.doneToday ?? 0), doneAmount: Number(row?.doneAmountToday ?? 0), failed: Number(row?.failedToday ?? 0) },
  }
}

/** Accounts the player deleted are kept only for the auto-approval count; the cards, like the list, leave them out. */
export async function readPayoutAccountStats(tenant: string) {
  const [row] = await db.select({
    total: sql<number>`count(*)::int`,
    pending: sql<number>`count(*) filter (where coalesce(${userPayoutAccounts.approvalStatus}, 'PENDING') = 'PENDING')::int`,
    approved: sql<number>`count(*) filter (where ${userPayoutAccounts.approvalStatus} = 'APPROVED')::int`,
    rejected: sql<number>`count(*) filter (where ${userPayoutAccounts.approvalStatus} = 'REJECTED')::int`,
  }).from(userPayoutAccounts).where(and(eq(userPayoutAccounts.tenant, tenant), isNull(userPayoutAccounts.deletedAt)))
  const stats = { total: Number(row?.total ?? 0), pending: Number(row?.pending ?? 0), approved: Number(row?.approved ?? 0), rejected: Number(row?.rejected ?? 0) }
  return { ...stats, approvalRate: percent(stats.approved, stats.total), rejectionRate: percent(stats.rejected, stats.total) }
}
