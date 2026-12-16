/**
 * Hard-delete a CREDIT agent, its whole subtree (sub-agents and their players) and every related row, and give the
 * chips its source handed it (net of what it gave back) back to that source: the whitelabel pool for a root agent,
 * the parent agent otherwise. Logic: src/domains/agents/services/purgeCreditAgent.ts. One transaction.
 *
 * Usage (from admin-backend):
 *   npm run purge:credit-agent -- --username sk100                 # DRY-RUN: shows everything, changes nothing
 *   npm run purge:credit-agent -- --username sk100 --apply         # deletes for real
 *   add --tenant <id> when the same username exists in more than one whitelabel
 *
 * Irreversible with --apply: bets, wallets and statements of the deleted accounts go too. audit_logs stay.
 */
import 'dotenv/config';

class DryRun extends Error {}

function arg(name: string): string | undefined {
	const i = process.argv.indexOf(`--${name}`);
	return i >= 0 ? process.argv[i + 1] : undefined;
}

const username = arg('username');
const tenant = arg('tenant');
const apply = process.argv.includes('--apply');
if (!username) {
	console.error('Usage: npm run purge:credit-agent -- --username <agent username> [--tenant <id>] [--apply]');
	process.exit(2);
}

const { db, pool } = await import('../src/db/client.js');
const { purgeCreditAgent } = await import('../src/domains/agents/services/purgeCreditAgent.js');

const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
let exitCode = 0;
try {
	await db.transaction(async (tx) => {
		const r = await purgeCreditAgent(tx as any, { username, tenant });
		console.log(`Mode            : ${apply ? 'APPLY (deletes for real)' : 'DRY-RUN (nothing is changed)'}`);
		console.log(`Agent           : ${r.username} (${r.rootAgentId}) in ${r.tenant}`);
		console.log(`Agents deleted  : ${r.agentIds.length} (this agent and every agent below it)`);
		console.log(`Players deleted : ${r.playerIds.length}${r.playerIds.length ? ` (ids ${r.playerIds.join(', ')})` : ''}`);
		if (r.referralOnlyPlayers) console.log(`Referral players: ${r.referralOnlyPlayers} kept (only their referral link to this subtree goes)`);
		console.log(`Chips held now  : ${money(r.heldBySubtree)} (agents + players of the subtree)`);
		console.log(`Chips returned  : ${money(r.netReturned)} to the ${r.source} (what it gave this agent, less what came back)`);
		console.log(`${r.source === 'whitelabel pool' ? 'Pool available ' : 'Parent chips   '} : ${money(r.sourceBefore)} then ${money(r.sourceAfter)}`);
		console.log('Rows deleted per table:');
		for (const d of r.deleted) console.log(`  ${d.table.padEnd(40)} ${d.rows}`);
		if (!apply) throw new DryRun();
	});
	console.log('\nDONE: committed.');
} catch (error) {
	if (error instanceof DryRun) {
		console.log('\nDRY-RUN: rolled back, nothing changed. Run again with --apply to delete.');
	} else {
		console.error('\nFAILED, rolled back, nothing changed:', error instanceof Error ? error.message : error);
		exitCode = 1;
	}
} finally {
	await pool.end().catch(() => {});
	process.exit(exitCode);
}
