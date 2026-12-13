/**
 * Hard-delete a CREDIT agent with its whole subtree (owner request 2026-12-13), inside the caller's transaction:
 *   - the agent, every agent below it, and every player whose users.agent_id is one of them;
 *   - every row that refers to them: rows found through foreign keys (deleted children first, recursively), rows
 *     in tables with a plain user_id / player_id / agent_id column, ledger_entries of the players' wallets, and the
 *     deleted accounts' own chip statements (credit_chip_ledger);
 *   - then the chips the agent's source handed it, net of what the agent gave back (its own chip statement rows
 *     with that source), are given back to the source: the whitelabel pool for a root agent (through
 *     WhitelabelCreditService.addCredit, so the pool's credit ledger records it), the parent agent's chip_balance
 *     otherwise. The source's chip statement gets one WITHDRAW row for it.
 * audit_logs are left alone (their resource_id is shared between kinds of resources). A staff account linked to the
 * subtree stops the purge. Throws on any problem; the caller rolls the transaction back.
 * CLI: admin-backend/scripts/purgeCreditAgent.ts (dry-run by default).
 */
import { randomUUID } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import { WhitelabelCreditService } from '@src/domains/common/services/WhitelabelCreditService.js';
import { WhitelabelCreditRepo } from '@src/repos/common/whitelabelCreditRepo.js';

export interface PurgeCreditAgentReport {
	tenant: string;
	username: string;
	rootAgentId: string;
	agentIds: string[];
	playerIds: number[];
	/** 'whitelabel pool' for a root agent, 'parent agent' otherwise. */
	source: 'whitelabel pool' | 'parent agent';
	parentAgentId: string | null;
	/** Chips the source handed the agent, net of what it gave back. Returned to the source when > 0. */
	netReturned: number;
	/** What the subtree held when it was deleted (agents' chip_balance + players' cash). Informational. */
	heldBySubtree: number;
	/** The source before and after: the pool's credit_available, or the parent agent's chip_balance. */
	sourceBefore: number;
	sourceAfter: number;
	/** Players attributed to the subtree only by a referral (no users.agent_id): kept, their attribution rows go. */
	referralOnlyPlayers: number;
	deleted: Array<{ table: string; rows: number }>;
}

type Tx = { execute(q: SQL): PromiseLike<unknown> };
type FkChild = { schema: string; table: string; childCol: string; parentCol: string; onDelete: string };

const ident = (name: string) => sql.raw('"' + name.replace(/"/g, '""') + '"');
const qualified = (schema: string, table: string) => sql.raw(`"${schema.replace(/"/g, '""')}"."${table.replace(/"/g, '""')}"`);
const num = (v: unknown) => {
	const n = Number(v ?? 0);
	return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};

export async function purgeCreditAgent(tx: Tx, opts: { username: string; tenant?: string }): Promise<PurgeCreditAgentReport> {
	const rows = async <T = any>(q: SQL) => (((await tx.execute(q)) as any).rows ?? []) as T[];
	const exec = async (q: SQL) => Number(((await tx.execute(q)) as any).rowCount ?? 0);
	const deleted = new Map<string, number>();
	const note = (table: string, n: number) => {
		if (n > 0) deleted.set(table, (deleted.get(table) ?? 0) + n);
	};

	// --- the agent ----------------------------------------------------------------------------------------------
	const username = String(opts.username ?? '').trim();
	if (!username) throw new Error('A username is required');
	let found = await rows<{ id: string; tenant_id: string; scheme_type: string; parent_agent_id: string | null; username: string }>(sql`
		SELECT a.id::text AS id, a.tenant_id, a.scheme_type::text AS scheme_type, a.parent_agent_id::text AS parent_agent_id, ac.username
		FROM agents a JOIN agent_credentials ac ON ac.agent_id = a.id
		WHERE lower(ac.username) = lower(${username})`);
	if (opts.tenant) found = found.filter((r) => r.tenant_id === opts.tenant);
	if (found.length === 0) throw new Error(`No agent with username "${username}"${opts.tenant ? ` in tenant ${opts.tenant}` : ''}`);
	if (found.length > 1) {
		throw new Error(`Username "${username}" exists in several tenants (${found.map((r) => r.tenant_id).join(', ')}): pass --tenant`);
	}
	const root = found[0];
	if (root.scheme_type !== 'CREDIT') throw new Error(`Agent "${root.username}" is not a CREDIT agent (scheme ${root.scheme_type})`);
	const tenant = root.tenant_id;

	// --- the subtree: agents below it (parent links and the closure table) and their players -------------------------
	const agentRows = await rows<{ id: string }>(sql`
		WITH RECURSIVE sub AS (
			SELECT id FROM agents WHERE id = ${root.id}::uuid
			UNION
			SELECT a.id FROM agents a JOIN sub ON a.parent_agent_id = sub.id WHERE a.tenant_id = ${tenant}
		)
		SELECT id::text AS id FROM sub
		UNION
		SELECT c.descendant_id::text FROM agent_hierarchy_closure c JOIN agents a ON a.id = c.descendant_id
		WHERE c.ancestor_id = ${root.id}::uuid AND a.tenant_id = ${tenant}`);
	const agentIds = [...new Set(agentRows.map((r) => r.id))];
	const agentArr = sql`ARRAY[${sql.join(agentIds.map((id) => sql`${id}`), sql`, `)}]::uuid[]`;
	const agentTextArr = sql`ARRAY[${sql.join(agentIds.map((id) => sql`${id}`), sql`, `)}]::text[]`;

	const players = await rows<{ id: number; staff: boolean }>(sql`
		SELECT u.id, EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id) AS staff
		FROM users u WHERE u.tenant = ${tenant} AND u.agent_id = ANY(${agentArr})`);
	const staff = players.filter((p) => p.staff);
	if (staff.length) throw new Error(`Staff accounts are linked to this subtree (user ids ${staff.map((p) => p.id).join(', ')}): not deleting`);
	const playerIds = players.map((p) => Number(p.id));
	const playerArr = sql`ARRAY[${sql.join([...playerIds, -1].map((id) => sql`${id}`), sql`, `)}]::int[]`;
	const playerTextArr = sql`ARRAY[${sql.join([...playerIds, -1].map((id) => sql`${String(id)}`), sql`, `)}]::text[]`;

	let referralOnlyPlayers = 0;
	const [hasReferral] = await rows<{ ok: boolean }>(sql`SELECT to_regclass('public.referral_attributions') IS NOT NULL AS ok`);
	if (hasReferral?.ok) {
		const refCols = await rows<{ column_name: string }>(sql`
			SELECT column_name FROM information_schema.columns
			WHERE table_schema = 'public' AND table_name = 'referral_attributions' AND column_name IN ('referrer_agent_id', 'agent_id')`);
		for (const { column_name } of refCols) {
			const [r] = await rows<{ n: number }>(sql`
				SELECT count(*)::int AS n FROM referral_attributions ra JOIN users u ON u.id = ra.referred_user_id
				WHERE ra.${ident(column_name)}::text = ANY(${agentTextArr}) AND NOT (u.id = ANY(${playerArr}))`).catch(() => [{ n: 0 }]);
			referralOnlyPlayers += Number(r?.n ?? 0);
		}
	}

	// --- figures before anything moves -------------------------------------------------------------------------------
	const sourceType = root.parent_agent_id ? 'agent' : 'whitelabel';
	const [given] = await rows<{ net: string }>(sql`
		SELECT COALESCE(SUM(amount), 0)::text AS net FROM credit_chip_ledger
		WHERE tenant_id = ${tenant} AND account_type = 'agent' AND account_id = ${root.id}
			AND counterparty_type = ${sourceType}::credit_entity_type
			${root.parent_agent_id ? sql`AND counterparty_id = ${root.parent_agent_id}` : sql``}`);
	const netReturned = Math.max(0, num(given?.net));
	const [held] = await rows<{ chips: string }>(sql`
		SELECT (COALESCE((SELECT SUM(chip_balance) FROM agents WHERE id = ANY(${agentArr})), 0)
			+ COALESCE((SELECT SUM(cash) FROM wallets WHERE user_id = ANY(${playerArr})), 0))::text AS chips`);

	// --- the delete: children first, through foreign keys ------------------------------------------------------------
	const fkCache = new Map<string, FkChild[]>();
	async function fkChildren(schema: string, table: string): Promise<FkChild[]> {
		const key = schema + '.' + table;
		const hit = fkCache.get(key);
		if (hit) return hit;
		const list = await rows<{ schema: string; table: string; child_cols: string[]; parent_cols: string[]; del: string }>(sql`
			SELECT cn.nspname AS schema, cc.relname AS table, c.confdeltype::text AS del,
				ARRAY(SELECT a.attname::text FROM unnest(c.conkey) WITH ORDINALITY k(n, i) JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.n ORDER BY k.i) AS child_cols,
				ARRAY(SELECT a.attname::text FROM unnest(c.confkey) WITH ORDINALITY k(n, i) JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.n ORDER BY k.i) AS parent_cols
			FROM pg_constraint c
			JOIN pg_class pc ON pc.oid = c.confrelid JOIN pg_namespace pn ON pn.oid = pc.relnamespace
			JOIN pg_class cc ON cc.oid = c.conrelid JOIN pg_namespace cn ON cn.oid = cc.relnamespace
			WHERE c.contype = 'f' AND pn.nspname = ${schema} AND pc.relname = ${table}`);
		const out: FkChild[] = [];
		for (const r of list) {
			if (r.child_cols.length !== 1) throw new Error(`Composite foreign key from ${r.table} to ${table}: not handled, nothing deleted`);
			out.push({ schema: r.schema, table: r.table, childCol: r.child_cols[0], parentCol: r.parent_cols[0], onDelete: r.del });
		}
		fkCache.set(key, out);
		return out;
	}

	async function deleteDeep(schema: string, table: string, where: SQL, path: string[] = []): Promise<void> {
		const key = schema + '.' + table;
		if (path.length > 10) throw new Error(`Foreign keys nest too deep below ${path[0]}: nothing deleted`);
		for (const child of await fkChildren(schema, table)) {
			const childKey = child.schema + '.' + child.table;
			if (childKey === key || path.includes(childKey)) continue; // self / cyclic links: the statement itself handles them
			if (child.onDelete === 'n' || child.onDelete === 'd') continue; // ON DELETE SET NULL / DEFAULT: the database clears them
			const childWhere = sql`${ident(child.childCol)} IN (SELECT ${ident(child.parentCol)} FROM ${qualified(schema, table)} WHERE ${where})`;
			await deleteDeep(child.schema, child.table, childWhere, [...path, key]);
		}
		note(table, await exec(sql`DELETE FROM ${qualified(schema, table)} WHERE ${where}`));
	}

	/** Every public base table with the named column, and that column's data type. */
	async function tablesWithColumn(column: string) {
		return rows<{ table: string; type: string }>(sql`
			SELECT c.table_name AS table, c.data_type AS type
			FROM information_schema.columns c JOIN information_schema.tables t
				ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
			WHERE c.table_schema = 'public' AND c.column_name = ${column}
			ORDER BY c.table_name`);
	}
	const SKIP = new Set(['users', 'agents', 'audit_logs']);

	// 1. players
	if (playerIds.length) {
		const [le] = await rows<{ ok: boolean }>(sql`
			SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'ledger_entries' AND column_name = 'wallet_id') AS ok`);
		if (le?.ok) {
			await deleteDeep('public', 'ledger_entries', sql`wallet_id IN (SELECT id FROM wallets WHERE user_id = ANY(${playerArr}))`);
		}
		note('credit_chip_ledger', await exec(sql`
			DELETE FROM credit_chip_ledger WHERE tenant_id = ${tenant} AND account_type = 'player' AND account_id = ANY(${playerTextArr})`));
		for (const column of ['user_id', 'player_id']) {
			for (const { table, type } of await tablesWithColumn(column)) {
				if (SKIP.has(table)) continue;
				const where = /int|numeric/.test(type)
					? sql`${ident(column)} = ANY(${playerArr})`
					: /char|text/.test(type)
						? sql`${ident(column)} = ANY(${playerTextArr})`
						: null;
				if (where) await deleteDeep('public', table, where);
			}
		}
		await deleteDeep('public', 'users', sql`id = ANY(${playerArr})`);
	}

	// 2. agents
	note('credit_chip_ledger', await exec(sql`
		DELETE FROM credit_chip_ledger WHERE tenant_id = ${tenant} AND account_type = 'agent' AND account_id = ANY(${agentTextArr})`));
	for (const { table, type } of await tablesWithColumn('agent_id')) {
		if (SKIP.has(table)) continue;
		const where = type === 'uuid'
			? sql`${ident('agent_id')} = ANY(${agentArr})`
			: /char|text/.test(type)
				? sql`${ident('agent_id')} = ANY(${agentTextArr})`
				: null;
		if (where) await deleteDeep('public', table, where);
	}
	await deleteDeep('public', 'agents', sql`id = ANY(${agentArr})`);

	const [leftA] = await rows<{ n: number }>(sql`SELECT count(*)::int AS n FROM agents WHERE id = ANY(${agentArr})`);
	const [leftU] = await rows<{ n: number }>(sql`SELECT count(*)::int AS n FROM users WHERE id = ANY(${playerArr})`);
	if (Number(leftA?.n) || Number(leftU?.n)) throw new Error('Some agents or players were not deleted: rolled back');

	// --- give the chips back to the source -----------------------------------------------------------------------------
	const remark = `Agent ${root.username} deleted: chips returned`;
	let sourceBefore = 0;
	let sourceAfter = 0;
	if (sourceType === 'whitelabel') {
		const readPool = async () =>
			num((await rows<{ v: string }>(sql`SELECT COALESCE(credit_available, 0)::text AS v FROM whitelabels WHERE id = ${tenant}`))[0]?.v);
		sourceBefore = await readPool();
		if (netReturned > 0) {
			await new WhitelabelCreditService(new WhitelabelCreditRepo()).addCredit(tenant, netReturned, remark, tx);
		}
		sourceAfter = await readPool();
	} else {
		const parentId = root.parent_agent_id as string;
		const [p] = await rows<{ v: string }>(sql`SELECT chip_balance::text AS v FROM agents WHERE id = ${parentId}::uuid FOR UPDATE`);
		if (!p) throw new Error('The parent agent was not found: rolled back');
		sourceBefore = num(p.v);
		if (netReturned > 0) await exec(sql`UPDATE agents SET chip_balance = chip_balance + ${netReturned} WHERE id = ${parentId}::uuid`);
		sourceAfter = num((await rows<{ v: string }>(sql`SELECT chip_balance::text AS v FROM agents WHERE id = ${parentId}::uuid`))[0]?.v);
	}
	if (netReturned > 0) {
		const accountId = sourceType === 'whitelabel' ? tenant : (root.parent_agent_id as string);
		await exec(sql`
			INSERT INTO credit_chip_ledger (tenant_id, transfer_id, account_type, account_id, counterparty_type, counterparty_id,
				kind, amount, balance_before, balance_after, remark, created_by, created_by_type)
			VALUES (${tenant}, ${randomUUID()}::uuid, ${sourceType}::credit_entity_type, ${accountId}, 'agent'::credit_entity_type, ${root.id},
				'WITHDRAW'::chip_movement_kind, ${netReturned}, ${sourceBefore}, ${sourceAfter}, ${remark}, 'purge-script', 'script')`);
	}

	return {
		tenant,
		username: root.username,
		rootAgentId: root.id,
		agentIds,
		playerIds,
		source: sourceType === 'whitelabel' ? 'whitelabel pool' : 'parent agent',
		parentAgentId: root.parent_agent_id,
		netReturned,
		heldBySubtree: num(held?.chips),
		sourceBefore,
		sourceAfter,
		referralOnlyPlayers,
		deleted: [...deleted.entries()].map(([table, n]) => ({ table, rows: n })).sort((a, b) => a.table.localeCompare(b.table)),
	};
}
