/**
 * One whitelabel's reads for the Net Position card (dashboardNetPositionService.ts), all time, in its own currency.
 * Design: docs/superpowers/specs/2026-12-18-dashboard-net-position-design.md.
 *
 * Rules every figure follows:
 *   - players only: an account holding any role in its tenant is staff and is left out (isPlayer);
 *   - cash players (REGULAR, SHARING_AGENT_PLAYER, COMMISSION_AGENT_PLAYER) for the cash and referral balances,
 *     credit players (AGENT_CREDIT, WHITELABEL_CREDIT) for the chips, whose wallets.cash is chips;
 *   - only ROOT agents settle with the house, so the agent lines list root agents only (a sub-agent settles with
 *     its parent and is part of the parent's figure);
 *   - house view: an agent paying the house is +, the house paying an agent is −; commission is a cost.
 * An agent whose engine read fails is logged, left out of its line and named in unreadAgents, which the card shows;
 * a failed read of the agents themselves fails the whole part, never three made-up zeros.
 */
import { eq, sql, type SQL } from 'drizzle-orm'
import { agentCredentials, agents } from '@shared/db/schema.js'
import { db } from '@/db/client.js'
import { CommissionPayoutsRepo } from '@/repos/settlements/CommissionPayoutsRepo.js'
import { isPlayer } from '@/services/dashboardOperationsService.js'
import { allBets } from '@/services/dashboardTabsService.js'
import type { NetPositionAgentRow, NetPositionPart } from '@/services/dashboardNetPositionService.js'

const EPOCH = new Date(0)
export const CASH_PLAYER_TYPES = sql`('REGULAR', 'SHARING_AGENT_PLAYER', 'COMMISSION_AGENT_PLAYER')`
export const CREDIT_PLAYER_TYPES = sql`('AGENT_CREDIT', 'WHITELABEL_CREDIT')`

const num = (value: unknown) => {
  const n = Number(value ?? 0)
  return Number.isFinite(n) ? n : 0
}

async function row(query: SQL): Promise<Record<string, unknown>> {
  const found = await db.execute(query)
  return (found.rows[0] as Record<string, unknown> | undefined) ?? {}
}

/** Deposits, withdrawals and withdrawals in progress of the tenant's players, all time. */
async function readMoney(tenant: string) {
  const player = isPlayer(sql`u`)
  const manual = (direction: 'credit' | 'debit') => {
    const types = direction === 'credit' ? sql`('deposit', 'admin_adjustment')` : sql`('withdrawal', 'admin_adjustment')`
    const notRequest = direction === 'credit' ? sql`AND (le.meta->>'depositRequestId' IS NULL OR le.meta->>'depositRequestId' = '')` : sql``
    return sql`(SELECT COALESCE(SUM(ABS(NULLIF(le.meta->>'originalAmount', '')::numeric)), 0)
      FROM ledger_entries le JOIN wallets w ON w.id = le.wallet_id JOIN users u ON u.id = w.user_id
      WHERE le.tenant = ${tenant} AND le.type = ${direction} AND le.meta IS NOT NULL
        AND le.meta->>'type' IN ${types} ${notRequest} AND ${player})`
  }
  const r = await row(sql`
    SELECT
      (SELECT COALESCE(SUM(d.amount), 0) FROM deposit_requests d JOIN users u ON u.id = d.user_id
        WHERE d.tenant = ${tenant} AND d.status::text = 'APPROVED' AND ${player}) + ${manual('credit')} AS deposits,
      (SELECT COALESCE(SUM(w.amount), 0) FROM withdrawal_requests w JOIN users u ON u.id = w.user_id
        WHERE w.tenant = ${tenant} AND w.status::text = 'COMPLETED' AND ${player}) + ${manual('debit')} AS withdrawals,
      (SELECT COALESCE(SUM(w.amount), 0) FROM withdrawal_requests w JOIN users u ON u.id = w.user_id
        WHERE w.tenant = ${tenant} AND w.status::text IN ('PENDING', 'PROCESSING') AND ${player}) AS in_progress`)
  return { deposits: num(r.deposits), withdrawals: num(r.withdrawals), withdrawalsInProgress: num(r.in_progress) }
}

/** What players hold now: cash players' cash and referral balance, credit players' chips. */
async function readBalances(tenant: string) {
  const r = await row(sql`
    SELECT
      COALESCE(SUM(w.cash) FILTER (WHERE u.player_type::text IN ${CASH_PLAYER_TYPES}), 0) AS cash,
      COALESCE(SUM(w.referral_balance) FILTER (WHERE u.player_type::text IN ${CASH_PLAYER_TYPES}), 0) AS referral,
      COALESCE(SUM(w.cash) FILTER (WHERE u.player_type::text IN ${CREDIT_PLAYER_TYPES}), 0) AS chips
    FROM wallets w JOIN users u ON u.id = w.user_id
    WHERE w.tenant = ${tenant} AND u.tenant = ${tenant} AND ${isPlayer(sql`u`)}`)
  return { cashBalance: num(r.cash), referralBalance: num(r.referral), creditChips: num(r.chips) }
}

/** Completed bonus awards by the distribution type they were granted with. */
async function readBonus(tenant: string): Promise<NetPositionPart['bonus']> {
  const r = await row(sql`
    SELECT
      COALESCE(SUM(b.amount) FILTER (WHERE b.distribution_type::text = 'instant_cash'), 0) AS cash_bonus,
      COALESCE(SUM(b.amount) FILTER (WHERE b.distribution_type::text = 'instant_otp'), 0) AS otp,
      COALESCE(SUM(b.amount) FILTER (WHERE b.distribution_type::text = 'roll_over'), 0) AS roll_over,
      COALESCE(SUM(b.amount) FILTER (WHERE b.distribution_type IS NULL), 0) AS other
    FROM bonus_awards b JOIN users u ON u.id = b.user_id
    WHERE u.tenant = ${tenant} AND b.status::text = 'completed' AND ${isPlayer(sql`u`)}`)
  return { cashBonus: num(r.cash_bonus), otp: num(r.otp), rollOver: num(r.roll_over), other: num(r.other) }
}

/** The house's GGR on the settled bets of credit players under no agent (settled outside the system). */
async function readDirectCredit(tenant: string, now: Date): Promise<number> {
  const r = await row(sql`
    SELECT COALESCE(SUM(x.house_all) FILTER (WHERE x.settled), 0) AS ggr
    FROM (${allBets({ tenant }, EPOCH, now)}) x JOIN users u ON u.id = x.user_id
    WHERE u.tenant = ${tenant} AND u.player_type::text = 'WHITELABEL_CREDIT' AND ${isPlayer(sql`u`)}`)
  return num(r.ggr)
}


/** A tenant's agent, with the columns the settlement engines read. */
export type NetPositionAgent = Awaited<ReturnType<typeof readTenantAgents>>[number]

/**
 * Every agent of the tenant, with AgentsRepo.list's columns. Unlike AgentsRepo.list, a failed read throws: an empty
 * list would turn the three agent lines into made-up zeros and move Net by their sum, with nothing to say so.
 */
async function readTenantAgents(tenant: string) {
  return db
    .select({
      id: agents.id,
      tenantId: agents.tenantId,
      schemeType: agents.schemeType,
      allowedDomains: agents.allowedDomains,
      status: agents.status,
      phone: agents.phone,
      parentAgentId: agents.parentAgentId,
      levelIndex: agents.levelIndex,
      tallyEnabled: agents.tallyEnabled,
      tallyDomains: agents.tallyDomains,
      carryForwardLoss: agents.carryForwardLoss,
      creditUsed: agents.creditUsed,
      creditAvailable: agents.creditAvailable,
      creditAlertThreshold: agents.creditAlertThreshold,
      settlementBalance: agents.settlementBalance,
      settlementBalanceSports: agents.settlementBalanceSports,
      settlementBalanceCasino: agents.settlementBalanceCasino,
      settlementBalanceMatka: agents.settlementBalanceMatka,
      createdAt: agents.createdAt,
      username: agentCredentials.username,
    })
    .from(agents)
    .leftJoin(agentCredentials, eq(agents.id, agentCredentials.agentId))
    .where(eq(agents.tenantId, tenant))
}

/** An agent line's rows, and the agents whose read failed ("name (Scheme)"), which the card names. */
export interface AgentRead {
  rows: NetPositionAgentRow[]
  unread: string[]
}

type AgentLike = Pick<NetPositionAgent, 'id' | 'username'>

/** `read` for each agent, at most `width` at a time; an agent whose read fails is logged, left out and named. */
async function eachAgent<A extends AgentLike>(
  scheme: 'Commission' | 'Sharing' | 'Credit',
  list: readonly A[],
  read: (agent: A) => Promise<{ total: number; pending: number }>,
  width = 4,
): Promise<AgentRead> {
  const rows: NetPositionAgentRow[] = []
  const unread: string[] = []
  const queue = [...list]
  const worker = async () => {
    for (let agent = queue.shift(); agent; agent = queue.shift()) {
      const username = agent.username ?? agent.id
      try {
        const { total, pending } = await read(agent)
        rows.push({ agentId: agent.id, username, total: num(total), pending: num(pending) })
      } catch (err) {
        console.error(`[netPosition] ${scheme} read failed for agent`, agent.id, err instanceof Error ? err.message : err)
        unread.push(`${username} (${scheme})`)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(width, list.length)) }, worker))
  return { rows, unread }
}

/**
 * The settlement engines, run to now. The Settlement Center's engines end the open window before the earliest
 * still-open bet, so a bet is shared once it settles; here that hold-back would leave the agents' share of every
 * bet after it in no line, while the players' side is already in Deposits and the cash balance.
 */
export async function netPositionEngines() {
  const { createSharingSettlementEngine } = await import('@/domains/agents/services/sharingSettlementWiring.js')
  const { createCreditSettlementEngine } = await import('@/domains/settlements/services/creditSettlement.js')
  return {
    sharing: createSharingSettlementEngine({ earliestOpenBetAt: null }),
    credit: await createCreditSettlementEngine({ earliestOpenBetAt: null }),
  }
}

/** Root COMMISSION agents: commission paid plus what the Settlement Center still has to pay, all cycles. */
async function readCommission(tenant: string, all: readonly NetPositionAgent[], roots: readonly NetPositionAgent[], now: Date): Promise<AgentRead> {
  if (roots.length === 0) return { rows: [], unread: [] }
  const { getWhitelabelCurrency } = await import('@src/shared/whitelabelConfig.js')
  const { createCommissionReportCalculator } = await import('@/domains/settlements/services/commissionReportCalculator.js')
  const currency = await getWhitelabelCurrency(tenant)
  const calculator = await createCommissionReportCalculator(tenant, all as any, new CommissionPayoutsRepo())
  return eachAgent('Commission', roots, async (agent) => {
    const unified = await calculator.getUnifiedCommission(agent.id, currency, tenant, { periodFrom: EPOCH, periodTo: now, mode: 'gross' })
    return { total: num(unified.paid) + num(unified.pending), pending: num(unified.pending) }
  })
}

/** Every P_L settlement of the agents, house view: FROM_AGENT (the agent paid the house) +, TO_AGENT −. */
async function settledSharingPL(ids: readonly string[]): Promise<Map<string, number>> {
  const found = (await db.execute(sql`
    SELECT t.agent_id::text AS agent_id,
      COALESCE(SUM(CASE WHEN t.direction = 'FROM_AGENT' THEN ABS(t.amount) WHEN t.direction = 'TO_AGENT' THEN -ABS(t.amount) ELSE 0 END), 0) AS settled
    FROM agent_settlement_transactions t
    WHERE t.settlement_type = 'P_L' AND t.agent_id::text IN (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})
    GROUP BY t.agent_id`)).rows as Array<{ agent_id: string; settled: unknown }>
  return new Map(found.map((r) => [r.agent_id, num(r.settled)]))
}

interface SharingIo {
  /** `remaining` > 0: the house still owes the agent (TO_AGENT). */
  engine: { pending: (agent: any, opts?: { now?: Date }) => Promise<{ remaining: number }> }
  settled: (ids: readonly string[]) => Promise<Map<string, number>>
}

/** Root SHARING agents: every P_L settlement plus the open window up to now, house view. */
export async function readSharing<A extends AgentLike>(roots: readonly A[], now: Date, io?: SharingIo): Promise<AgentRead> {
  if (roots.length === 0) return { rows: [], unread: [] }
  const { engine, settled: readSettled }: SharingIo = io ?? { engine: (await netPositionEngines()).sharing, settled: settledSharingPL }
  const settled = await readSettled(roots.map((agent) => agent.id))
  return eachAgent('Sharing', roots, async (agent) => {
    const pending = -num((await engine.pending(agent, { now })).remaining)
    return { total: (settled.get(agent.id) ?? 0) + pending, pending }
  })
}

interface CreditIo {
  engine: {
    windowState: (agent: any, from: Date, to: Date) => Promise<{ totalGgr: number }>
    /** `pendingAmount` is −GGR of the open window: what the house pays the agent. */
    pending: (agent: any, opts?: { now?: Date }) => Promise<{ pendingAmount: number }>
  }
}

/** Root CREDIT agents: 100% of their whole subtree's GGR since the site's start, and the open window, house view. */
export async function readCredit<A extends AgentLike>(roots: readonly A[], now: Date, io?: CreditIo): Promise<AgentRead> {
  if (roots.length === 0) return { rows: [], unread: [] }
  const { engine }: CreditIo = io ?? { engine: (await netPositionEngines()).credit }
  return eachAgent('Credit', roots, async (agent) => {
    const whole = await engine.windowState(agent, EPOCH, now)
    const open = await engine.pending(agent, { now })
    return { total: num(whole.totalGgr), pending: -num(open.pendingAmount) }
  })
}

/** What readNetPositionPart reads; the unit tests stand in for the database and the engines. */
export interface NetPositionReadDeps {
  agents: (tenant: string) => Promise<NetPositionAgent[]>
  money: (tenant: string) => Promise<Pick<NetPositionPart, 'deposits' | 'withdrawals' | 'withdrawalsInProgress'>>
  balances: (tenant: string) => Promise<Pick<NetPositionPart, 'cashBalance' | 'referralBalance' | 'creditChips'>>
  bonus: (tenant: string) => Promise<NetPositionPart['bonus']>
  directCredit: (tenant: string, now: Date) => Promise<number>
  commission: (tenant: string, all: readonly NetPositionAgent[], roots: readonly NetPositionAgent[], now: Date) => Promise<AgentRead>
  sharing: (roots: readonly NetPositionAgent[], now: Date) => Promise<AgentRead>
  credit: (roots: readonly NetPositionAgent[], now: Date) => Promise<AgentRead>
}

const DATABASE: NetPositionReadDeps = {
  agents: readTenantAgents,
  money: readMoney,
  balances: readBalances,
  bonus: readBonus,
  directCredit: readDirectCredit,
  commission: readCommission,
  sharing: (roots, now) => readSharing(roots, now),
  credit: (roots, now) => readCredit(roots, now),
}

export async function readNetPositionPart(tenant: string, now: Date, deps: NetPositionReadDeps = DATABASE): Promise<NetPositionPart> {
  const all = await deps.agents(tenant)
  const roots = (scheme: string) => all.filter((agent) => agent.parentAgentId == null && agent.schemeType === scheme)
  const [money, balances, bonus, directCreditPL, commission, sharing, credit] = await Promise.all([
    deps.money(tenant),
    deps.balances(tenant),
    deps.bonus(tenant),
    deps.directCredit(tenant, now),
    deps.commission(tenant, all, roots('COMMISSION'), now),
    deps.sharing(roots('SHARING'), now),
    deps.credit(roots('CREDIT'), now),
  ])
  return {
    ...money,
    ...balances,
    bonus,
    directCreditPL,
    commission: commission.rows,
    sharing: sharing.rows,
    credit: credit.rows,
    unreadAgents: [...commission.unread, ...sharing.unread, ...credit.unread],
  }
}
