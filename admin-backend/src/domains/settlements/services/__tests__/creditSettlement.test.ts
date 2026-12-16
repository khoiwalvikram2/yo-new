/**
 * CREDIT settlement (owner 2026-12-13): 100% of the subtree's game P/L since the last POSTED settlement, settled by the
 * direct parent; pendingAmount = −GGR (> 0 TO_AGENT: players won, < 0 FROM_AGENT: players lost).
 * Run with: node --import tsx --test src/domains/settlements/services/__tests__/creditSettlement.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
	asCreditContributions,
	chipAccountUnsettledPnl,
	creditBalanceTotals,
	creditBreakdownByDomain,
	creditLastSettlementDates,
	creditPendingByAgent,
	creditPendingFromGgr,
	creditWindow,
	CREDIT_NOTHING_TO_SETTLE,
	CreditSettlementEngine,
	isCreditOpeningRow,
	mayHandleCreditAgent,
	planCreditSettlement,
	type CreditSettlementWriter,
} from '../creditSettlement.js';

const T0 = new Date('2026-12-01T00:00:00.000Z');
const T1 = new Date('2026-12-05T00:00:00.000Z');
const NOW = new Date('2026-12-10T00:00:00.000Z');

describe('CREDIT pending maths', () => {
	it('pendingAmount = −GGR: players lose (GGR > 0) → negative (FROM_AGENT); players win → positive (TO_AGENT)', () => {
		assert.equal(creditPendingFromGgr(1500), -1500);
		assert.equal(creditPendingFromGgr(-420.555), 420.56);
		assert.equal(creditPendingFromGgr(0), 0);
		assert.ok(!Object.is(creditPendingFromGgr(0), -0));
		assert.equal(creditPendingFromGgr(Number.NaN), 0);
	});

	it('breakdown: amount = agentShare = −GGR per domain, shareRate 100, no cut', () => {
		const rows = creditBreakdownByDomain({ sports: 300, casino: -100, matka: 0 });
		assert.deepEqual(rows.map((r) => r.domain), ['sports', 'casino', 'matka']);
		assert.deepEqual(rows.map((r) => r.amount), [-300, 100, 0]);
		assert.deepEqual(rows.map((r) => r.agentShare), [-300, 100, 0]);
		assert.deepEqual(rows.map((r) => r.shareRate), [100, 100, 100]);
		assert.deepEqual(rows.map((r) => r.cutAmount), [0, 0, 0]);
		assert.deepEqual(rows.map((r) => r.percentage), [75, 25, 0]);
	});

	it('window: from the last POSTED settlement end (else creation) to now, capped before the earliest open bet', () => {
		assert.deepEqual(creditWindow({ last: null, agentCreatedAt: T0, now: NOW }), { periodFrom: T0, periodTo: NOW, openBetCutoff: null });
		const w = creditWindow({ last: { periodFrom: T0, periodTo: T1 }, agentCreatedAt: T0, now: NOW });
		assert.equal(w.periodFrom.getTime(), T1.getTime());
		assert.equal(w.periodTo.getTime(), NOW.getTime());
		const open = new Date('2026-12-07T00:00:00.000Z');
		const capped = creditWindow({ last: { periodFrom: T0, periodTo: T1 }, agentCreatedAt: T0, now: NOW, earliestOpenBetAt: open });
		assert.equal(capped.periodTo.getTime(), open.getTime());
		assert.equal(capped.openBetCutoff?.getTime(), open.getTime());
		// An open bet before the window start never ends the window before it starts.
		const early = creditWindow({ last: { periodFrom: T0, periodTo: T1 }, agentCreatedAt: T0, now: NOW, earliestOpenBetAt: T0 });
		assert.equal(early.periodTo.getTime(), T1.getTime());
	});

	it('plan: whole amount only; 0 pending refused; a different amount refused; 0/absent = all', () => {
		assert.deepEqual(planCreditSettlement(0), { ok: false, message: CREDIT_NOTHING_TO_SETTLE });
		assert.deepEqual(planCreditSettlement(0.004, 0), { ok: false, message: CREDIT_NOTHING_TO_SETTLE });
		assert.deepEqual(planCreditSettlement(-250, 0), { ok: true, amount: -250, direction: 'FROM_AGENT' });
		assert.deepEqual(planCreditSettlement(125.5, null), { ok: true, amount: 125.5, direction: 'TO_AGENT' });
		assert.deepEqual(planCreditSettlement(-250, 250), { ok: true, amount: -250, direction: 'FROM_AGENT' });
		const partial = planCreditSettlement(-250, 100);
		assert.equal(partial.ok, false);
		assert.match((partial as any).message, /partial amounts are not allowed/);
	});

	it('opening rows: only a 0-amount CREDIT row is one', () => {
		assert.equal(isCreditOpeningRow({ totalAmount: '0.00' }, 'CREDIT'), true);
		assert.equal(isCreditOpeningRow({ totalAmount: '-12.00' }, 'CREDIT'), false);
		assert.equal(isCreditOpeningRow({ totalAmount: '0.00' }, 'SHARING'), false);
		const dates = creditLastSettlementDates([
			{ agentId: 'a', status: 'POSTED', totalAmount: '0', createdAt: NOW },
			{ agentId: 'a', status: 'POSTED', totalAmount: '-40', createdAt: T1 },
			{ agentId: 'b', status: 'POSTED', totalAmount: '0', createdAt: T1 },
		]);
		assert.equal(dates.get('a')?.getTime(), T1.getTime());
		assert.equal(dates.has('b'), false);
	});

	it('who handles a CREDIT agent: the admin its roots, an agent its direct children only', () => {
		assert.equal(mayHandleCreditAgent({ type: 'admin' }, { id: 'r', parentAgentId: null }), true);
		assert.equal(mayHandleCreditAgent({ type: 'admin' }, { id: 'c', parentAgentId: 'r' }), false);
		assert.equal(mayHandleCreditAgent({ type: 'agent', agentId: 'r' }, { id: 'c', parentAgentId: 'r' }), true);
		assert.equal(mayHandleCreditAgent({ type: 'agent', agentId: 'r' }, { id: 'g', parentAgentId: 'c' }), false);
		assert.equal(mayHandleCreditAgent({ type: 'agent', agentId: 'r' }, { id: 'r', parentAgentId: null }), false);
		assert.equal(mayHandleCreditAgent({ type: 'agent', agentId: null }, { id: 'c', parentAgentId: null }), false);
	});

	it('contributions: share = pl (100%), no cut', () => {
		const t = { sports: { pl: -50, share: 0, cutAmount: 50 }, casino: { pl: 20, share: 0, cutAmount: -20 }, matka: { pl: 0, share: 0, cutAmount: 0 } };
		const out = asCreditContributions({
			directPlayers: [{ playerId: 1, playerName: null, playerUsername: 'p1', pl: -30, share: 0, domainBreakdown: t, contributionPercentage: 100, isDirectPlayer: true }],
			subAgents: [{ subAgentId: 's', subAgentName: 's', subAgentUsername: 's', totalPL: 7, totalShare: 0, playerCount: 0, domainBreakdown: t, contributionPercentage: 0, players: [] }],
			totals: { directPL: -30, subAgentPL: 7, directShare: 0, subAgentShare: 0, directPlayersCount: 1, subAgentsCount: 1 },
		});
		assert.equal(out.directPlayers[0].share, -30);
		assert.deepEqual(out.directPlayers[0].domainBreakdown.sports, { pl: -50, share: -50, cutAmount: 0 });
		assert.equal(out.subAgents[0].totalShare, 7);
		assert.equal(out.totals.directShare, -30);
		assert.equal(out.totals.subAgentShare, 7);
	});
});

function fakeEngine(opts: { ggr: { sports: number; casino: number; matka: number }; last?: { periodFrom: Date; periodTo: Date } | null; openBet?: Date | null }) {
	const reads: Array<{ domain: string; from: Date; to: Date; scope: string }> = [];
	const reader = (domain: string) => async (p: any) => {
		reads.push({ domain, from: p.from, to: p.to, scope: p.scope });
		return { ggr: (opts.ggr as any)[domain] };
	};
	let last = opts.last ?? null;
	const engine = new CreditSettlementEngine({
		readers: { getSportsGGR: reader('sports'), getCasinoGGR: reader('casino'), getMatkaGGR: reader('matka') } as any,
		lastPostedSettlement: async () => last,
		now: () => NOW,
		earliestOpenBetAt: async () => opts.openBet ?? null,
	});
	const posted: any[] = [];
	const txns: any[] = [];
	const locks: string[] = [];
	const writer: CreditSettlementWriter = {
		lockAgent: async (id) => { locks.push(id); },
		openAndPostSettlement: async (p) => {
			posted.push(p);
			last = { periodFrom: p.periodFrom, periodTo: p.periodTo };
			return { id: 'set-' + posted.length, ...p, status: 'POSTED' };
		},
		recordTransaction: async (p) => { txns.push(p); return { id: 'txn-' + txns.length, ...p, createdAt: NOW }; },
	};
	return { engine, writer, reads, posted, txns, locks };
}

const AGENT = { id: 'credit-1', tenantId: 't1', createdAt: T0, parentAgentId: 'parent-1', schemeType: 'CREDIT', allowedDomains: ['sports'] };

describe('CreditSettlementEngine', () => {
	it('reads every domain of the downline (a short allowedDomains hides nothing)', async () => {
		const { engine, reads } = fakeEngine({ ggr: { sports: 100, casino: 50, matka: -30 }, last: { periodFrom: T0, periodTo: T1 } });
		const state = await engine.pending(AGENT);
		assert.deepEqual(reads.map((r) => r.domain), ['sports', 'casino', 'matka']);
		assert.ok(reads.every((r) => r.scope === 'downline' && r.from.getTime() === T1.getTime() && r.to.getTime() === NOW.getTime()));
		assert.equal(state.totalGgr, 120);
		assert.equal(state.pendingAmount, -120);
		assert.equal(state.direction, 'FROM_AGENT');
	});

	it('settle posts the whole window (signed), records the history transaction, and moves nothing else', async () => {
		const f = fakeEngine({ ggr: { sports: 100, casino: 50, matka: -30 }, last: { periodFrom: T0, periodTo: T1 } });
		const out = await f.engine.settle({ agent: AGENT, writer: f.writer, currency: 'INR', tenant: 't1', notes: 'cash received', settledByAgentId: 'parent-1', settledByUuid: null });
		assert.equal(out.ok, true);
		assert.deepEqual(f.locks, ['credit-1']);
		assert.equal(f.posted.length, 1);
		assert.equal(f.posted[0].totalAmount, -120);
		assert.equal(f.posted[0].periodFrom.getTime(), T1.getTime());
		assert.equal(f.posted[0].periodTo.getTime(), NOW.getTime());
		assert.equal(f.posted[0].settledByAgentId, 'parent-1');
		assert.deepEqual(
			{ amount: f.txns[0].amount, direction: f.txns[0].direction, previousBalance: f.txns[0].previousBalance, newBalance: f.txns[0].newBalance, settlementType: f.txns[0].settlementType },
			{ amount: 120, direction: 'FROM_AGENT', previousBalance: -120, newBalance: 0, settlementType: 'P_L' }
		);
		// The next window starts where this one ended: nothing left to settle now.
		const again = await f.engine.settle({ agent: AGENT, writer: f.writer, currency: 'INR', tenant: 't1', notes: 'again', settledByAgentId: 'parent-1', settledByUuid: null });
		assert.deepEqual(again, { ok: false, message: CREDIT_NOTHING_TO_SETTLE });
		assert.equal(f.posted.length, 1);
	});

	it('settle refuses a 0 pending, and a partial amount', async () => {
		const zero = fakeEngine({ ggr: { sports: 0, casino: 0, matka: 0 } });
		assert.deepEqual(
			await zero.engine.settle({ agent: AGENT, writer: zero.writer, currency: 'INR', tenant: 't1', notes: 'n', settledByAgentId: null, settledByUuid: null }),
			{ ok: false, message: CREDIT_NOTHING_TO_SETTLE }
		);
		assert.equal(zero.posted.length, 0);
		const partial = fakeEngine({ ggr: { sports: -500, casino: 0, matka: 0 } });
		const out = await partial.engine.settle({ agent: AGENT, writer: partial.writer, currency: 'INR', tenant: 't1', notes: 'n', requestedAmount: 100, settledByAgentId: null, settledByUuid: null });
		assert.equal(out.ok, false);
		assert.equal(partial.posted.length, 0);
	});

	it('settle of the displayed window: periodTo clamped to the open-bet cutoff and to the requested end', async () => {
		const open = new Date('2026-12-08T00:00:00.000Z');
		const f = fakeEngine({ ggr: { sports: -10, casino: 0, matka: 0 }, last: { periodFrom: T0, periodTo: T1 }, openBet: open });
		const requested = new Date('2026-12-09T00:00:00.000Z');
		const out = await f.engine.settle({ agent: AGENT, writer: f.writer, currency: 'INR', tenant: 't1', notes: 'n', requestedPeriodTo: requested, settledByAgentId: null, settledByUuid: null });
		assert.equal(out.ok, true);
		assert.equal(f.posted[0].periodTo.getTime(), open.getTime());
		assert.equal(f.posted[0].totalAmount, 10);
		const g = fakeEngine({ ggr: { sports: -10, casino: 0, matka: 0 }, last: { periodFrom: T0, periodTo: T1 } });
		const early = new Date('2026-12-06T00:00:00.000Z');
		await g.engine.settle({ agent: AGENT, writer: g.writer, currency: 'INR', tenant: 't1', notes: 'n', requestedPeriodTo: early, settledByAgentId: null, settledByUuid: null });
		assert.equal(g.posted[0].periodTo.getTime(), early.getTime());
	});
});

describe('ChipAccount.unsettledPnl', () => {
	it('AGENT account → its CREDIT pending; PLAYER → null; non-CREDIT agent → null; memoised per request', async () => {
		const { engine } = fakeEngine({ ggr: { sports: 40, casino: 0, matka: 0 } });
		let finds = 0;
		const findAgent = async (id: string) => {
			finds++;
			return id === 'sharing-1' ? { ...AGENT, id, schemeType: 'SHARING' } : { ...AGENT, id };
		};
		const ctx = { user: { type: 'admin' }, tenant: 't1' };
		assert.equal(await chipAccountUnsettledPnl({ accountType: 'PLAYER', id: '7' }, {}, ctx, { findAgent, engine }), null);
		assert.equal(await chipAccountUnsettledPnl({ accountType: 'AGENT', id: 'credit-1' }, {}, ctx, { findAgent, engine }), -40);
		assert.equal(await chipAccountUnsettledPnl({ accountType: 'AGENT', id: 'credit-1' }, {}, ctx, { findAgent, engine }), -40);
		assert.equal(finds, 1);
		assert.equal(await chipAccountUnsettledPnl({ accountType: 'AGENT', id: 'sharing-1' }, {}, ctx, { findAgent, engine }), null);
	});
});

describe('CREDIT pending for a list (agent list, dashboard Agents tab)', () => {
	it('reads each CREDIT agent through one engine, a few at a time; a failed read is left out', async () => {
		const pending: Record<string, number> = { a: -200, b: 300, c: 0 };
		let inFlight = 0;
		let peak = 0;
		const engine = {
			pending: async (agent: { id: string }) => {
				inFlight++;
				peak = Math.max(peak, inFlight);
				await new Promise((r) => setTimeout(r, 5));
				inFlight--;
				if (agent.id === 'boom') throw new Error('read failed');
				return { pendingAmount: pending[agent.id] } as any;
			},
		} as any;
		const agents = ['a', 'b', 'c', 'boom', 'a2', 'a3', 'a4', 'a5'].map((id) => ({ ...AGENT, id }));
		for (const id of ['a2', 'a3', 'a4', 'a5']) pending[id] = -1;
		const quiet = console.error;
		console.error = () => {};
		try {
			const out = await creditPendingByAgent(agents, { engine, concurrency: 3 });
			assert.deepEqual(Object.fromEntries(out), { a: -200, b: 300, c: 0, a2: -1, a3: -1, a4: -1, a5: -1 });
			assert.equal(out.has('boom'), false);
			assert.ok(peak <= 3, `at most 3 reads at once, saw ${peak}`);
		} finally {
			console.error = quiet;
		}
		assert.deepEqual(Object.fromEntries(await creditPendingByAgent([], { engine })), {});
	});

	it('owed = what agents owe the caller (negative pending), owing = what the caller owes them, count |pending| ≥ 0.01', () => {
		assert.deepEqual(creditBalanceTotals([-200, 300, 0, -0.5, 0.004, 12.34]), { owed: 200.5, owing: 312.34, withBalance: 4 });
		assert.deepEqual(creditBalanceTotals([]), { owed: 0, owing: 0, withBalance: 0 });
	});
});
