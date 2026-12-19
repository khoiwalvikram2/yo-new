/**
 * The Net Position card's reads with stand-in engines and SQL (no database): which agents are read, the house-view
 * signs of the SHARING and CREDIT lines, agents whose read fails, and engines that run to now. The SQL itself has
 * the read-only integration tests next to this file.
 *   node --env-file-if-exists=.env --test --import tsx src/services/__tests__/dashboardNetPositionReadsUnit.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  netPositionEngines,
  readCredit,
  readNetPositionPart,
  readSharing,
  type NetPositionReadDeps,
} from '../dashboardNetPositionReads.js';

const now = new Date('2026-12-18T12:00:00.000Z');

const agent = (id: string, schemeType: string, parentAgentId: string | null = null) =>
  ({ id, username: id, schemeType, parentAgentId, tenantId: 't' }) as any;

function stubDeps(over: Partial<NetPositionReadDeps> = {}) {
  const seen: Record<string, string[]> = {};
  const deps: NetPositionReadDeps = {
    agents: async () => [
      agent('c1', 'COMMISSION'), agent('c2', 'COMMISSION', 'c1'),
      agent('s1', 'SHARING'), agent('s2', 'SHARING', 's1'),
      agent('k1', 'CREDIT'), agent('k2', 'CREDIT', 'k1'),
    ],
    money: async () => ({ deposits: 10, withdrawals: 0, withdrawalsInProgress: 0 }),
    balances: async () => ({ cashBalance: 0, referralBalance: 0, creditChips: 0 }),
    bonus: async () => ({ cashBonus: 0, otp: 0, rollOver: 0, other: 0 }),
    directCredit: async () => 0,
    commission: async (_tenant, all, roots) => {
      seen.commissionAll = all.map((a) => a.id);
      seen.commission = roots.map((a) => a.id);
      return { rows: [], unread: [] };
    },
    sharing: async (roots) => {
      seen.sharing = roots.map((a) => a.id);
      return { rows: [], unread: ['s1 (Sharing)'] };
    },
    credit: async (roots) => {
      seen.credit = roots.map((a) => a.id);
      return { rows: [], unread: [] };
    },
    ...over,
  };
  return { deps, seen };
}

describe('readNetPositionPart', () => {
  it('a failed agents read fails the whole part, never three made-up zeros', async () => {
    const { deps } = stubDeps({ agents: async () => { throw new Error('db down'); } });
    await assert.rejects(() => readNetPositionPart('t', now, deps), /db down/);
  });

  it('only root agents settle with the house; the unread ones are named', async () => {
    const { deps, seen } = stubDeps();
    const part = await readNetPositionPart('t', now, deps);
    assert.deepEqual(seen.commission, ['c1']);
    assert.deepEqual(seen.sharing, ['s1']);
    assert.deepEqual(seen.credit, ['k1']);
    assert.equal(seen.commissionAll.length, 6, 'the commission calculator gets the whole tree');
    assert.deepEqual(part.unreadAgents, ['s1 (Sharing)']);
    assert.equal(part.deposits, 10);
  });
});

describe('readSharing', () => {
  it('is every settlement plus the open window up to now, house view', async () => {
    const asked: Array<Date | undefined> = [];
    const engine = {
      pending: async (a: { id: string }, opts?: { now?: Date }) => {
        asked.push(opts?.now);
        // s1: the house still owes the agent 200; s3: the agent owes the house 50.
        return { remaining: a.id === 's1' ? 200 : -50 };
      },
    };
    const out = await readSharing([agent('s1', 'SHARING'), agent('s3', 'SHARING')], now, {
      engine,
      settled: async () => new Map([['s1', 500]]),
    });
    const rows = [...out.rows].sort((a, b) => a.agentId.localeCompare(b.agentId));
    assert.deepEqual(rows, [
      { agentId: 's1', username: 's1', total: 300, pending: -200 },
      { agentId: 's3', username: 's3', total: 50, pending: 50 },
    ]);
    assert.deepEqual(asked, [now, now], "the open window ends at the request's now");
    assert.deepEqual(out.unread, []);
  });

  it('an agent whose read fails is named and the others kept', async () => {
    const engine = {
      pending: async (a: { id: string }) => {
        if (a.id === 's2') throw new Error('engine down');
        return { remaining: 0 };
      },
    };
    const out = await readSharing([agent('s1', 'SHARING'), agent('s2', 'SHARING')], now, { engine, settled: async () => new Map() });
    assert.deepEqual(out.rows.map((r) => r.agentId), ['s1']);
    assert.deepEqual(out.unread, ['s2 (Sharing)']);
  });
});

describe('readCredit', () => {
  it("is the subtree's GGR since the epoch; not settled is the open window", async () => {
    const engine = {
      windowState: async (_a: unknown, from: Date, to: Date) => {
        assert.equal(from.getTime(), 0);
        assert.equal(to, now);
        return { totalGgr: 1000 };
      },
      pending: async (_a: unknown, opts?: { now?: Date }) => {
        assert.equal(opts?.now, now);
        return { pendingAmount: -150 };
      },
    };
    const out = await readCredit([agent('k1', 'CREDIT')], now, { engine });
    assert.deepEqual(out.rows, [{ agentId: 'k1', username: 'k1', total: 1000, pending: 150 }]);
  });
});

describe('netPositionEngines', () => {
  it('run to now: no open-bet hold-back, unlike the Settlement Center', async () => {
    const { createSharingSettlementEngine } = await import('@/domains/agents/services/sharingSettlementWiring.js');
    assert.equal(typeof (createSharingSettlementEngine() as any).deps.earliestOpenBetAt, 'function', 'the Settlement Center holds back');
    const engines = await netPositionEngines();
    assert.equal((engines.sharing as any).deps.earliestOpenBetAt, undefined);
    assert.equal((engines.credit as any).deps.earliestOpenBetAt, undefined);
  });
});
