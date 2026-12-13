import { sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { AgentSettlementsRepo } from '@/repos/agents/AgentSettlementsRepo';
import { AgentSettlementTransactionsRepo } from '@/repos/settlements/AgentSettlementTransactionsRepo';
import {
	capWindowAtOpenBet,
	HALF_CENT,
	round2,
	SHARE_DOMAINS,
	sharingDirection,
	type ShareDomain,
	type SharingDirection,
} from '../../agents/services/SharingSettlementEngine';
import type { VerticalReaders } from '../../agents/services/VerticalReaders';

/**
 * CREDIT settlement (owner decision 2026-12-13): a CREDIT agent's game P/L is settled in the Settlement Center by its
 * DIRECT parent (the whitelabel admin for a root agent), 100% of it, window by window. Its chips still move only by
 * Deposit / Withdraw (ChipService); settling never moves chips or wallets. The money changes hands outside the system
 * and the settlement records that it did.
 *
 * - Scope: every player of the agent's subtree (its own players and its sub-agents' players), the same 'downline'
 *   scope and GGR reader the SHARING engine uses (HybridGGRReader → LiveGGRReader: settled bets, stakes − payouts,
 *   half-open createdAt window, whitelabel filter, users.agent_id or a confirmed referral). All three domains are read
 *   whatever the agent's allowedDomains say, so a narrowed domain list never hides P/L the subtree made.
 * - Window: [last POSTED settlement's periodTo (the agent's creation when it has none), now), ended before the earliest
 *   still-open bet of the same players (capWindowAtOpenBet), so a bet open at settlement time is settled in a later
 *   window once it has a result. Migration 0028 posted a 0 opening settlement for every CREDIT agent that existed, so
 *   their first window starts at deploy.
 * - Sign, the same convention as the SHARING pending fields, so a pending row reads the same for both schemes:
 *     pendingAmount = −(subtree GGR)
 *     > 0  TO_AGENT    players won: the parent pays the agent;
 *     < 0  FROM_AGENT  players lost: the agent pays the parent.
 * - Settling posts the whole window (no partial amounts): one POSTED agent_settlements row of totalAmount =
 *   pendingAmount and one agent_settlement_transactions row (Settlement History, dashboard activity). The next window
 *   starts at its periodTo, so the pending figure is 0 straight after.
 * - 0-amount CREDIT rows (the migration's opening rows; the app never posts one) are left out of every history list.
 */

export interface CreditAgentLike {
	id: string;
	tenantId: string;
	createdAt: Date | string;
	parentAgentId?: string | null;
	schemeType?: string | null;
}

export type CreditDomainGgr = Record<ShareDomain, number>;

export const CREDIT_NOTHING_TO_SETTLE = 'Nothing to settle: the unsettled P/L of this CREDIT agent is 0.';
export const CREDIT_DIRECT_PARENT_ONLY = 'Only the direct parent settles a CREDIT agent.';

const toDate = (d: Date | string) => (d instanceof Date ? d : new Date(d));

/** The pending amount of a window from its subtree GGR (stakes − payouts): −GGR, rounded to cents. */
export function creditPendingFromGgr(ggr: number): number {
	if (!Number.isFinite(ggr)) return 0;
	const r = round2(-ggr);
	return r === 0 ? 0 : r;
}

/**
 * The open CREDIT window: from the last POSTED settlement's end (the agent's creation when there is none) to now,
 * ended before the earliest still-open bet when that is earlier. Never ends before it starts.
 */
export function creditWindow(params: {
	last: { periodFrom: Date; periodTo: Date } | null;
	agentCreatedAt: Date;
	now: Date;
	earliestOpenBetAt?: Date | null;
}): { periodFrom: Date; periodTo: Date; openBetCutoff: Date | null } {
	const periodFrom = new Date((params.last ? params.last.periodTo : params.agentCreatedAt).getTime());
	const end = new Date(Math.max(params.now.getTime(), periodFrom.getTime()));
	const capped = capWindowAtOpenBet({ floor: periodFrom, periodTo: end, earliestOpenBetAt: params.earliestOpenBetAt ?? null });
	return { periodFrom, periodTo: capped.periodTo, openBetCutoff: capped.openBetCutoff };
}

/**
 * What a settlement of `pending` posts. A CREDIT settlement is always the whole window: 0 (or no amount) means "all
 * of it", and any other amount must be that whole amount (the figure the caller was shown). Nothing pending is refused.
 */
export function planCreditSettlement(
	pending: number,
	requestedAmount?: number | null
): { ok: true; amount: number; direction: 'TO_AGENT' | 'FROM_AGENT' } | { ok: false; message: string } {
	const owed = round2(pending);
	if (!Number.isFinite(owed) || Math.abs(owed) < HALF_CENT) return { ok: false, message: CREDIT_NOTHING_TO_SETTLE };
	if (requestedAmount != null && Number.isFinite(requestedAmount) && requestedAmount > 0) {
		if (Math.abs(round2(requestedAmount) - Math.abs(owed)) >= HALF_CENT) {
			return {
				ok: false,
				message: `A CREDIT settlement settles the whole unsettled P/L (${Math.abs(owed).toFixed(2)}, ${owed > 0 ? 'to be paid to the agent' : 'to be collected from the agent'}); partial amounts are not allowed. Refresh and settle again.`,
			};
		}
	}
	return { ok: true, amount: owed, direction: owed > 0 ? 'TO_AGENT' : 'FROM_AGENT' };
}

/**
 * The settlement-centre breakdown rows (SettlementDomainBreakdownItem) of a CREDIT window: amount = the players' P/L
 * (−GGR), agentShare = what the settlement posts for the domain (the same −GGR, in the pendingAmount sign),
 * shareRate 100, no cut.
 */
export function creditBreakdownByDomain(ggr: CreditDomainGgr) {
	const totalAbs = SHARE_DOMAINS.reduce((s, d) => s + Math.abs(ggr[d] ?? 0), 0);
	return SHARE_DOMAINS.map((d) => {
		const pl = creditPendingFromGgr(ggr[d] ?? 0);
		return {
			domain: d,
			amount: pl,
			percentage: totalAbs > 0 ? Math.round((Math.abs(ggr[d] ?? 0) / totalAbs) * 1000) / 10 : 0,
			shareRate: 100,
			agentShare: pl,
			cutAmount: 0,
			cutPercentage: 0,
		};
	});
}

/** A 0-amount settlement of a CREDIT agent: the opening row of migration 0028. History and "last settlement" skip it. */
export function isCreditOpeningRow(row: { totalAmount: unknown }, schemeType: string | null | undefined): boolean {
	if (schemeType !== 'CREDIT') return false;
	const amount = Number(row.totalAmount);
	return !Number.isFinite(amount) || Math.abs(amount) < HALF_CENT;
}

/**
 * Who may settle (and see in the Settlement Center) a CREDIT agent: its direct parent only. An admin (whitelabel)
 * caller settles the ROOT CREDIT agents of its tenant; an agent caller its direct CREDIT children. Tenant is checked
 * by the caller before this.
 */
export function mayHandleCreditAgent(
	caller: { type: 'admin' } | { type: 'agent'; agentId: string | null | undefined },
	target: { id: string; parentAgentId?: string | null }
): boolean {
	if (caller.type === 'agent') {
		if (!caller.agentId || target.id === caller.agentId) return false;
		return target.parentAgentId === caller.agentId;
	}
	return target.parentAgentId == null;
}

// ---------------------------------------------------------------------------
// Engine (I/O through deps)
// ---------------------------------------------------------------------------

export interface CreditEngineDeps {
	readers: Pick<VerticalReaders, 'getSportsGGR' | 'getCasinoGGR' | 'getMatkaGGR'>;
	lastPostedSettlement(agentId: string): Promise<{ periodFrom: Date; periodTo: Date } | null>;
	now(): Date;
	/** The creation time of the earliest still-open bet of the subtree's players in [from, to); null when none. */
	earliestOpenBetAt?(agent: CreditAgentLike, from: Date, to: Date): Promise<Date | null>;
}

export interface CreditPendingState {
	periodFrom: Date;
	periodTo: Date;
	ggrByDomain: CreditDomainGgr;
	totalGgr: number;
	/** −GGR: > 0 TO_AGENT (the parent pays the agent), < 0 FROM_AGENT (the agent pays the parent). */
	pendingAmount: number;
	direction: SharingDirection;
	openBetCutoff: Date | null;
}

export interface CreditSettlementWriter {
	lockAgent(agentId: string): Promise<void>;
	openAndPostSettlement(p: {
		agentId: string;
		periodFrom: Date;
		periodTo: Date;
		totalAmount: number;
		currency: string;
		settledByAgentId: string | null;
		postedBy: string | null;
	}): Promise<any>;
	recordTransaction(p: {
		tenant: string;
		agentId: string;
		settlementType: 'P_L';
		amount: number;
		direction: 'TO_AGENT' | 'FROM_AGENT';
		previousBalance: number;
		newBalance: number;
		notes: string;
		settledBy?: string;
	}): Promise<any>;
}

export type CreditSettlementOutcome =
	| {
			ok: true;
			settlement: any;
			transaction: any;
			periodFrom: Date;
			periodTo: Date;
			amount: number;
			direction: 'TO_AGENT' | 'FROM_AGENT';
	  }
	| { ok: false; message: string };

export class CreditSettlementEngine {
	constructor(private readonly deps: CreditEngineDeps) {}

	/** The window open at `now` (see creditWindow). */
	async openWindow(agent: CreditAgentLike, now: Date = this.deps.now()) {
		const last = await this.deps.lastPostedSettlement(agent.id);
		const base = creditWindow({ last, agentCreatedAt: toDate(agent.createdAt), now });
		if (!this.deps.earliestOpenBetAt || !(base.periodTo.getTime() > base.periodFrom.getTime())) return base;
		const earliestOpenBetAt = await this.deps.earliestOpenBetAt(agent, base.periodFrom, base.periodTo);
		return creditWindow({ last, agentCreatedAt: toDate(agent.createdAt), now, earliestOpenBetAt });
	}

	/** The subtree GGR of [from, to) per domain, every domain read. */
	async windowState(agent: CreditAgentLike, from: Date, to: Date, openBetCutoff: Date | null = null): Promise<CreditPendingState> {
		const ggrByDomain: CreditDomainGgr = { sports: 0, casino: 0, matka: 0 };
		if (to.getTime() > from.getTime()) {
			const readers = this.deps.readers;
			const read = { sports: readers.getSportsGGR, casino: readers.getCasinoGGR, matka: readers.getMatkaGGR } as const;
			for (const d of SHARE_DOMAINS) {
				const res = await read[d].call(readers, { agentId: agent.id, from, to, scope: 'downline' });
				const g = Number(res?.ggr ?? 0);
				ggrByDomain[d] = round2(Number.isFinite(g) ? g : 0);
			}
		}
		const totalGgr = round2(ggrByDomain.sports + ggrByDomain.casino + ggrByDomain.matka);
		const pendingAmount = creditPendingFromGgr(totalGgr);
		return { periodFrom: from, periodTo: to, ggrByDomain, totalGgr, pendingAmount, direction: sharingDirection(pendingAmount), openBetCutoff };
	}

	/** What is unsettled for the agent now: the open window's state. */
	async pending(agent: CreditAgentLike, opts: { now?: Date } = {}): Promise<CreditPendingState> {
		const win = await this.openWindow(agent, opts.now ?? this.deps.now());
		return this.windowState(agent, win.periodFrom, win.periodTo, win.openBetCutoff);
	}

	/**
	 * Settle the open window inside the caller's transaction, after the writer's lock (a concurrent second settle of
	 * the same agent waits, then finds the window already settled). `requestedPeriodTo` is the end of the window the
	 * caller was shown (the pending row's periodTo): settling exactly that window posts exactly the amount shown. It is
	 * clamped to now and to the open-bet cutoff.
	 */
	async settle(params: {
		agent: CreditAgentLike;
		writer: CreditSettlementWriter;
		currency: string;
		tenant: string;
		notes: string;
		requestedAmount?: number | null;
		requestedPeriodTo?: Date | null;
		settledByAgentId: string | null;
		settledByUuid: string | null;
		now?: Date;
	}): Promise<CreditSettlementOutcome> {
		const { agent, writer } = params;
		await writer.lockAgent(agent.id);
		const now = params.now ?? this.deps.now();
		const win = await this.openWindow(agent, now);
		let periodTo = win.periodTo;
		if (params.requestedPeriodTo != null) {
			const requested = params.requestedPeriodTo.getTime();
			if (!Number.isFinite(requested)) return { ok: false, message: 'Invalid settlement period end.' };
			periodTo = new Date(Math.min(requested, win.periodTo.getTime()));
		}
		if (!(periodTo.getTime() > win.periodFrom.getTime())) return { ok: false, message: CREDIT_NOTHING_TO_SETTLE };
		const state = await this.windowState(agent, win.periodFrom, periodTo, win.openBetCutoff);
		const planned = planCreditSettlement(state.pendingAmount, params.requestedAmount);
		if (!planned.ok) return planned;

		const settlement = await writer.openAndPostSettlement({
			agentId: agent.id,
			periodFrom: win.periodFrom,
			periodTo,
			totalAmount: planned.amount,
			currency: params.currency,
			settledByAgentId: params.settledByAgentId,
			postedBy: params.settledByUuid,
		});
		const transaction = await writer.recordTransaction({
			tenant: params.tenant,
			agentId: agent.id,
			settlementType: 'P_L',
			amount: Math.abs(planned.amount),
			direction: planned.direction,
			previousBalance: planned.amount,
			newBalance: 0,
			notes: params.notes,
			settledBy: params.settledByUuid ?? undefined,
		});
		return { ok: true, settlement, transaction, periodFrom: win.periodFrom, periodTo, amount: planned.amount, direction: planned.direction };
	}
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

/** The real engine: HybridGGRReader, the last POSTED agent_settlements row, LiveGGRReader's open-bet cutoff. */
export async function createCreditSettlementEngine(opts: { readers?: CreditEngineDeps['readers']; earliestOpenBetAt?: CreditEngineDeps['earliestOpenBetAt'] | null } = {}) {
	const settlementsRepo = new AgentSettlementsRepo();
	let readers = opts.readers;
	if (!readers) {
		const { HybridGGRReader } = await import('../../agents/services/HybridGGRReader');
		readers = new HybridGGRReader();
	}
	let earliestOpenBetAt: CreditEngineDeps['earliestOpenBetAt'];
	if (opts.earliestOpenBetAt !== undefined) {
		earliestOpenBetAt = opts.earliestOpenBetAt ?? undefined;
	} else {
		const { LiveGGRReader } = await import('../../agents/services/LiveGGRReader');
		const openBets = new LiveGGRReader();
		earliestOpenBetAt = (agent, from, to) => openBets.earliestOpenBetForAgent({ agentId: agent.id, from, to, scope: 'downline' });
	}
	return new CreditSettlementEngine({
		readers,
		lastPostedSettlement: (agentId) => settlementsRepo.getLastPostedSettlement(agentId),
		now: () => new Date(),
		earliestOpenBetAt,
	});
}

/** The engine's writes bound to one transaction; the lock serialises settlements of one agent. */
export function createCreditSettlementWriter(tx: any): CreditSettlementWriter {
	const settlementsRepo = new AgentSettlementsRepo();
	const transactionsRepo = new AgentSettlementTransactionsRepo();
	return {
		async lockAgent(agentId) {
			await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'credit-settlement:' + agentId}))`);
		},
		async openAndPostSettlement(p) {
			const row = await settlementsRepo.open(
				{ agentId: p.agentId, periodFrom: p.periodFrom, periodTo: p.periodTo, totalAmount: p.totalAmount, currency: p.currency, settledByAgentId: p.settledByAgentId },
				tx
			);
			return settlementsRepo.post({ settlementId: row.id, postedBy: p.postedBy }, tx);
		},
		async recordTransaction(p) {
			return transactionsRepo.create(p as any, tx);
		},
	};
}

/** Runs a CREDIT settlement in one transaction (lock, settlement row, history transaction). */
export async function runCreditSettlement(
	params: Omit<Parameters<CreditSettlementEngine['settle']>[0], 'writer'> & { engine?: CreditSettlementEngine }
): Promise<CreditSettlementOutcome> {
	const engine = params.engine ?? (await createCreditSettlementEngine());
	return db.transaction(async (tx) => engine.settle({ ...params, writer: createCreditSettlementWriter(tx) }));
}

// ---------------------------------------------------------------------------
// Settlement-centre rows
// ---------------------------------------------------------------------------

export interface CreditPendingFields {
	pendingAmount: number;
	settlementDirection: SharingDirection;
	periodFrom: string;
	periodTo: string;
	/** Always 0: a CREDIT window is settled whole, never in part. */
	settledThisPeriod: number;
	/** The window's whole amount (= pendingAmount), so "Settled X of Y" reads 0 of Y. */
	totalShareForPeriod: number;
	settlementBreakdownByDomain: ReturnType<typeof creditBreakdownByDomain>;
	state: CreditPendingState;
}

export async function creditPendingFields(engine: CreditSettlementEngine, agent: CreditAgentLike, now?: Date): Promise<CreditPendingFields> {
	const state = await engine.pending(agent, { now });
	return {
		pendingAmount: state.pendingAmount,
		settlementDirection: state.direction,
		periodFrom: state.periodFrom.toISOString(),
		periodTo: state.periodTo.toISOString(),
		settledThisPeriod: 0,
		totalShareForPeriod: state.pendingAmount,
		settlementBreakdownByDomain: creditBreakdownByDomain(state.ggrByDomain),
		state,
	};
}

type Triple = { sports: { pl: number; share: number; cutAmount: number }; casino: { pl: number; share: number; cutAmount: number }; matka: { pl: number; share: number; cutAmount: number } };
type ContributionPlayer = { playerId: number | string; playerName: string | null; playerUsername: string | null; pl: number; share: number; domainBreakdown: Triple; contributionPercentage: number; isDirectPlayer: boolean; subAgentId?: string; subAgentName?: string };
type ContributionSubAgent = { subAgentId: string; subAgentName: string | null; subAgentUsername: string | null; totalPL: number; totalShare: number; playerCount: number; domainBreakdown: Triple; contributionPercentage: number; players: ContributionPlayer[] };
export type CreditContributions = { directPlayers: ContributionPlayer[]; subAgents: ContributionSubAgent[]; totals: { directPL: number; subAgentPL: number; directShare: number; subAgentShare: number; directPlayersCount: number; subAgentsCount: number } };

/**
 * A CREDIT agent's settlement is 100% of its players' P/L, so each contribution's share is its P/L (in the
 * pendingAmount sign) and there is no cut. Rewrites contributions computed with no sharing rate.
 */
export function asCreditContributions(c: CreditContributions): CreditContributions {
	const triple = (t: Triple): Triple => ({
		sports: { pl: t.sports.pl, share: t.sports.pl, cutAmount: 0 },
		casino: { pl: t.casino.pl, share: t.casino.pl, cutAmount: 0 },
		matka: { pl: t.matka.pl, share: t.matka.pl, cutAmount: 0 },
	});
	const player = (p: ContributionPlayer): ContributionPlayer => ({ ...p, share: p.pl, domainBreakdown: triple(p.domainBreakdown) });
	return {
		directPlayers: c.directPlayers.map(player),
		subAgents: c.subAgents.map((s) => ({ ...s, totalShare: s.totalPL, domainBreakdown: triple(s.domainBreakdown), players: s.players.map(player) })),
		totals: { ...c.totals, directShare: c.totals.directPL, subAgentShare: c.totals.subAgentPL },
	};
}

/** The CREDIT contributions of [from, to): the contribution service with no sharing rate (pl only), then share = pl. */
export async function creditContributions(agentId: string, from: Date, to: Date, tenant: string): Promise<CreditContributions> {
	const { SettlementContributionService } = await import('./SettlementContributionService');
	const service = new SettlementContributionService({ rateRows: async () => [] });
	return asCreditContributions((await service.getPlayerContributions(agentId, from, to, tenant)) as any);
}

const domainRows = (t: Triple) => SHARE_DOMAINS.map((d) => ({ domain: d, pl: t[d].pl, share: t[d].share, cutAmount: t[d].cutAmount }));
const playerRow = (p: ContributionPlayer) => ({
	playerId: String(p.playerId),
	playerName: p.playerName,
	playerUsername: p.playerUsername,
	pl: p.pl,
	share: p.share,
	domainBreakdown: domainRows(p.domainBreakdown),
	contributionPercentage: p.contributionPercentage,
	isDirectPlayer: p.isDirectPlayer,
	subAgentId: p.subAgentId,
	subAgentName: p.subAgentName,
});

/** Contributions in the GraphQL shapes (PlayerSettlementContribution / SubAgentSettlementContribution). */
export function creditContributionRows(c: CreditContributions) {
	return {
		players: c.directPlayers.map(playerRow),
		topPlayers: [...c.directPlayers].sort((a, b) => Math.abs(b.pl) - Math.abs(a.pl)).slice(0, 10).map(playerRow),
		subAgents: c.subAgents.map((s) => ({
			subAgentId: s.subAgentId,
			subAgentName: s.subAgentName,
			subAgentUsername: s.subAgentUsername,
			totalPL: s.totalPL,
			totalShare: s.totalShare,
			playerCount: s.playerCount,
			domainBreakdown: domainRows(s.domainBreakdown),
			contributionPercentage: s.contributionPercentage,
			players: s.players.map(playerRow),
		})),
	};
}

/**
 * One CREDIT EnhancedPendingSettlement row (the shape SHARING rows have), with its contributions when asked for.
 */
export async function creditEnhancedPendingRow(params: {
	agent: CreditAgentLike;
	username: string | null;
	fields: CreditPendingFields;
	tenant: string;
	lastSettlementDate: string | null;
	totalSettledToAgent: number;
	withContributions: boolean;
}) {
	const { agent, fields } = params;
	let contributions: CreditContributions | null = null;
	if (params.withContributions && fields.state.periodTo.getTime() > fields.state.periodFrom.getTime()) {
		contributions = await creditContributions(agent.id, fields.state.periodFrom, fields.state.periodTo, params.tenant);
	}
	const rows = contributions ? creditContributionRows(contributions) : { topPlayers: [], subAgents: [] };
	return {
		agentId: agent.id,
		agent: { id: agent.id, username: params.username, schemeType: 'CREDIT' },
		schemeType: 'CREDIT',
		pendingAmount: fields.pendingAmount,
		settlementDirection: fields.settlementDirection,
		periodFrom: fields.periodFrom,
		periodTo: fields.periodTo,
		settledThisPeriod: fields.settledThisPeriod,
		totalShareForPeriod: fields.totalShareForPeriod,
		totalSettledToAgent: params.totalSettledToAgent,
		settlementType: 'P_L',
		lastSettlementDate: params.lastSettlementDate,
		settlementBreakdownByDomain: fields.settlementBreakdownByDomain,
		directPlayersContribution: contributions?.totals.directShare ?? 0,
		subAgentsContribution: contributions?.totals.subAgentShare ?? 0,
		directPlayersCount: contributions?.totals.directPlayersCount ?? 0,
		subAgentsCount: contributions?.totals.subAgentsCount ?? 0,
		topPlayers: rows.topPlayers,
		subAgents: rows.subAgents,
	};
}

/**
 * The last real settlement date of each CREDIT agent: the newest POSTED row that is not a 0 opening row.
 * `rows` newest first (AgentSettlementsRepo.listBatch order).
 */
export function creditLastSettlementDates(rows: ReadonlyArray<{ agentId: string; status: string; totalAmount: unknown; createdAt: Date | string | null }>): Map<string, Date> {
	const out = new Map<string, Date>();
	for (const row of rows) {
		if (out.has(row.agentId) || row.status !== 'POSTED' || isCreditOpeningRow(row, 'CREDIT') || !row.createdAt) continue;
		const d = toDate(row.createdAt);
		if (!Number.isNaN(d.getTime())) out.set(row.agentId, d);
	}
	return out;
}

/**
 * ChipAccount.unsettledPnl: for an AGENT account, that agent's CREDIT pending amount (> 0 its parent owes it, < 0 it
 * owes its parent); null for a PLAYER account or a non-CREDIT agent. The ChipAccount itself is already scoped by
 * ChipService (an admin its tenant's CREDIT accounts, an agent its own subtree). Memoised per request.
 */
const unsettledMemo = new WeakMap<object, Map<string, Promise<number | null>>>();
export async function chipAccountUnsettledPnl(
	parent: { accountType?: unknown; id?: unknown } | null,
	_args: unknown,
	ctx: any,
	deps: { findAgent?: (id: string) => Promise<CreditAgentLike | null>; engine?: CreditSettlementEngine } = {}
): Promise<number | null> {
	if (!parent || parent.accountType !== 'AGENT' || parent.id == null) return null;
	const id = String(parent.id);
	const key = ctx && typeof ctx === 'object' ? ctx : null;
	let memo = key ? unsettledMemo.get(key) : undefined;
	if (key && !memo) {
		memo = new Map();
		unsettledMemo.set(key, memo);
	}
	const cached = memo?.get(id);
	if (cached) return cached;
	const run = (async () => {
		try {
			const findAgent = deps.findAgent ?? (async (agentId: string) => {
				const { AgentsRepo } = await import('@/repos/agents/AgentsRepo');
				return (await new AgentsRepo().findById(agentId)) as any;
			});
			const agent = await findAgent(id);
			if (!agent || agent.schemeType !== 'CREDIT') return null;
			const callerTenant = ctx?.tenant ?? ctx?.whitelabel?.id ?? null;
			if (callerTenant && ctx?.user?.type === 'agent' && agent.tenantId !== callerTenant) return null;
			const engine = deps.engine ?? (await creditSettlementDeps.engine());
			return (await engine.pending(agent)).pendingAmount;
		} catch (err) {
			console.error('[ChipAccount.unsettledPnl] failed for agent', id, err instanceof Error ? err.message : err);
			return null;
		}
	})();
	memo?.set(id, run);
	return run;
}

/**
 * The CREDIT pending amount of each agent (the agent list's pendingSettlement, the dashboard Agents tab), read through
 * one engine. Each agent has its own window (its own last settlement and open-bet cutoff), so no single batched GGR
 * read covers them: the reads run at most `concurrency` agents at a time. A failed read is logged and left out.
 */
export async function creditPendingByAgent(
	agents: readonly CreditAgentLike[],
	opts: { engine?: CreditSettlementEngine; concurrency?: number } = {}
): Promise<Map<string, number>> {
	const out = new Map<string, number>();
	if (agents.length === 0) return out;
	const engine = opts.engine ?? (await creditSettlementDeps.engine());
	const queue = [...agents];
	const worker = async () => {
		for (let agent = queue.shift(); agent; agent = queue.shift()) {
			try {
				out.set(agent.id, (await engine.pending(agent)).pendingAmount);
			} catch (err) {
				console.error('[creditPendingByAgent] failed for agent', agent.id, err instanceof Error ? err.message : err);
			}
		}
	};
	const width = Math.max(1, Math.min(opts.concurrency ?? 4, agents.length));
	await Promise.all(Array.from({ length: width }, worker));
	return out;
}

/**
 * Totals of CREDIT pending amounts, from the settling parent's side: `owed` = what the agents owe it (players lost,
 * negative pending) as a positive sum; `owing` = what it owes them (positive pending); `withBalance` = agents with
 * |pending| ≥ 0.01.
 */
export function creditBalanceTotals(pending: Iterable<number>): { owed: number; owing: number; withBalance: number } {
	let owed = 0;
	let owing = 0;
	let withBalance = 0;
	for (const p of pending) {
		if (!Number.isFinite(p) || Math.abs(p) < HALF_CENT) continue;
		if (p < 0) owed += -p;
		else owing += p;
		withBalance++;
	}
	return { owed: round2(owed), owing: round2(owing), withBalance };
}

// ---------------------------------------------------------------------------
// Callers (settleAgent, legacy AgentsMutation.settleAgent, history reads)
// ---------------------------------------------------------------------------

/** A 0-amount CREDIT opening row is left out of a history list. `schemeOf` gives the agent's scheme. */
export function withoutCreditOpeningRows<T extends { agentId: string; totalAmount: unknown }>(
	rows: readonly T[],
	schemeOf: (agentId: string) => string | null | undefined
): T[] {
	return rows.filter((row) => !isCreditOpeningRow(row, schemeOf(row.agentId)));
}

export interface SettleCreditParams {
	agent: CreditAgentLike;
	tenant: string;
	notes: string;
	requestedAmount?: number | null;
	requestedPeriodTo?: Date | null;
	settledByAgentId: string | null;
	settledByUuid: string | null;
}

/** Settles a CREDIT agent in one transaction, in the whitelabel's base currency. */
export async function settleCreditAgent(params: SettleCreditParams): Promise<CreditSettlementOutcome> {
	const { getAppConfigDb } = await import('@/repos/app-config/appConfigRepo.js');
	const appConfig = await getAppConfigDb(params.agent.tenantId);
	const currency = appConfig?.baseCurrency || 'INR';
	try {
		return await runCreditSettlement({ ...params, currency });
	} catch (error: any) {
		const code = error?.code ?? error?.constraint;
		if (code === '23505' || (typeof code === 'string' && code.includes('agent_settlements_agent_period_open_key'))) {
			return { ok: false, message: 'A settlement for this period is already in progress. Please retry in a moment.' };
		}
		return { ok: false, message: error?.message || 'Failed to complete settlement. All operations rolled back.' };
	}
}

/** The seams the resolvers call through, so tests can replace the I/O. */
export const creditSettlementDeps = {
	settle: (params: SettleCreditParams) => settleCreditAgent(params),
	engine: () => createCreditSettlementEngine(),
};

/**
 * The settleAgent (top-level) CREDIT branch, after the caller, tenant, notes, amount and the agent-caller direct-child
 * checks of executeSettleAgent. An admin settles only ROOT CREDIT agents (each sub-agent is settled by its parent).
 */
export async function executeCreditSettle(
	input: { settlementType?: string; amount?: number; periodTo?: string | null; notes: string },
	ctx: any,
	agent: CreditAgentLike & { tenantId: string },
	tenant: string,
	settledByUuid: string | null
): Promise<{ success: boolean; message: string; settlement: any }> {
	const isAgentCaller = ctx?.user?.type === 'agent';
	const caller = isAgentCaller ? { type: 'agent' as const, agentId: ctx?.user?.agentId } : { type: 'admin' as const };
	if (!mayHandleCreditAgent(caller, agent)) {
		return { success: false, message: isAgentCaller ? 'You can only settle your direct sub-agents.' : CREDIT_DIRECT_PARENT_ONLY, settlement: null };
	}
	if (input.settlementType !== 'P_L' && input.settlementType !== 'CREDIT') {
		return { success: false, message: 'CREDIT agents can only have P_L settlements.', settlement: null };
	}
	let requestedPeriodTo: Date | null = null;
	if (input.periodTo != null && input.periodTo !== '') {
		requestedPeriodTo = new Date(input.periodTo);
		if (Number.isNaN(requestedPeriodTo.getTime())) {
			return { success: false, message: 'Invalid periodTo for the CREDIT settlement window.', settlement: null };
		}
	}
	const outcome = await creditSettlementDeps.settle({
		agent,
		tenant,
		notes: input.notes,
		requestedAmount: input.amount ?? 0,
		requestedPeriodTo,
		settledByAgentId: isAgentCaller && ctx?.user?.agentId ? String(ctx.user.agentId) : null,
		settledByUuid,
	});
	if (!outcome.ok) return { success: false, message: outcome.message, settlement: null };
	const { db: client } = await import('@/db/client');
	const { eq } = await import('drizzle-orm');
	const { agentCredentials } = await import('@shared/db/schema/agents');
	const [credential] = await client.select().from(agentCredentials).where(eq(agentCredentials.agentId, agent.id)).limit(1);
	const txn = outcome.transaction ?? {};
	return {
		success: true,
		message: 'Settlement completed successfully',
		settlement: {
			...txn,
			agent: { id: agent.id, username: credential?.username || null, schemeType: 'CREDIT' },
			createdAt: txn.createdAt instanceof Date ? txn.createdAt.toISOString() : String(txn.createdAt ?? new Date().toISOString()),
		},
	};
}

/**
 * The deprecated AgentsMutation.settleAgent for a CREDIT target (its own caller checks ran: tenant, direct child for
 * an agent). Settles the open window whole, up to input.periodTo; returns the posted AgentSettlement.
 */
export async function executeLegacyCreditSettle(
	input: { periodTo?: string | null },
	ctx: any,
	agent: CreditAgentLike & { tenantId: string }
) {
	const isAgentCaller = ctx?.user?.type === 'agent';
	const caller = isAgentCaller ? { type: 'agent' as const, agentId: ctx?.user?.agentId } : { type: 'admin' as const };
	if (!mayHandleCreditAgent(caller, agent)) throw new Error(CREDIT_DIRECT_PARENT_ONLY);
	const requestedPeriodTo = input.periodTo ? new Date(input.periodTo) : null;
	if (requestedPeriodTo && Number.isNaN(requestedPeriodTo.getTime())) throw new Error('Invalid settlement period end.');
	const rawId = ctx?.user?.sub ?? ctx?.user?.id;
	const settledByUuid = typeof rawId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawId) ? rawId : null;
	const outcome = await creditSettlementDeps.settle({
		agent,
		tenant: agent.tenantId,
		notes: 'Settled (CREDIT P/L)',
		requestedAmount: 0,
		requestedPeriodTo,
		settledByAgentId: isAgentCaller && ctx?.user?.agentId ? String(ctx.user.agentId) : null,
		settledByUuid,
	});
	if (!outcome.ok) throw new Error(outcome.message);
	const s = outcome.settlement ?? {};
	const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : d == null ? null : String(d));
	const totalAmount = Number(s.totalAmount ?? outcome.amount);
	return {
		id: s.id,
		agentId: agent.id,
		periodFrom: iso(s.periodFrom ?? outcome.periodFrom),
		periodTo: iso(s.periodTo ?? outcome.periodTo),
		totalAmount,
		direction: totalAmount >= 0 ? 'TO_AGENT' : 'FROM_AGENT',
		currency: s.currency ?? 'INR',
		status: s.status ?? 'POSTED',
		postedAt: iso(s.postedAt),
		postedBy: s.postedBy ?? null,
		createdAt: iso(s.createdAt) ?? new Date().toISOString(),
		notes: 'Settled (CREDIT P/L)',
	};
}

/**
 * agents.settlementSummary for a CREDIT agent: its open window (not the requested period, which a CREDIT settlement
 * never uses), 100% of the subtree P/L, and the last real settlement (0 opening rows skipped). `rows` newest first.
 */
export async function creditSettlementSummary(
	agent: CreditAgentLike & { tenantId: string },
	rows: ReadonlyArray<{ status: string; totalAmount: unknown; periodTo: Date | string; createdAt: Date | string | null }>,
	currency: string
) {
	const engine = await creditSettlementDeps.engine();
	const fields = await creditPendingFields(engine, agent);
	const last = rows.find((r) => r.status === 'POSTED' && !isCreditOpeningRow(r, 'CREDIT')) ?? null;
	const g = fields.state.ggrByDomain;
	let rowsOut: ReturnType<typeof creditContributionRows> = { players: [], topPlayers: [], subAgents: [] };
	let totals: CreditContributions['totals'] | null = null;
	if (fields.state.periodTo.getTime() > fields.state.periodFrom.getTime() && Math.abs(fields.pendingAmount) >= HALF_CENT) {
		const c = await creditContributions(agent.id, fields.state.periodFrom, fields.state.periodTo, agent.tenantId);
		rowsOut = creditContributionRows(c);
		totals = c.totals;
	}
	return {
		netPL: fields.pendingAmount,
		sharePercentage: 100,
		settlementDue: fields.pendingAmount,
		settlementDirection: fields.settlementDirection,
		lastSettlementDate: last ? toDate(last.periodTo).toISOString() : null,
		lastSettlementAmount: last ? Number(last.totalAmount) : null,
		currency,
		sportsPL: creditPendingFromGgr(g.sports),
		casinoPL: creditPendingFromGgr(g.casino),
		matkaPL: creditPendingFromGgr(g.matka),
		sportsShare: creditPendingFromGgr(g.sports),
		casinoShare: creditPendingFromGgr(g.casino),
		matkaShare: creditPendingFromGgr(g.matka),
		settlementBreakdownByDomain: fields.settlementBreakdownByDomain.filter((d) => d.amount !== 0),
		directPlayersContribution: totals?.directShare ?? 0,
		subAgentsContribution: totals?.subAgentShare ?? 0,
		directPlayersCount: totals?.directPlayersCount ?? 0,
		subAgentsCount: totals?.subAgentsCount ?? 0,
		topPlayers: rowsOut.topPlayers,
		subAgents: rowsOut.subAgents,
	};
}
