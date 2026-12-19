/**
 * The dashboard's Net Position card (owner 2026-12-18): the site's all-time money down to one Net figure. These
 * tests cover the arithmetic and the "All whitelabels" adding with stand-in reads; the readers have their own
 * read-only integration test.
 *   node --test --import tsx src/services/__tests__/dashboardNetPosition.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildSchema, getNamedType, isNonNullType, type GraphQLObjectType } from 'graphql';
import { typeDefs } from '@src/types/graphql.js';
import {
  buildNetPosition,
  getNetPosition,
  memoizeByTenant,
  type NetPositionDeps,
  type NetPositionPart,
} from '../dashboardNetPositionService.js';

const now = new Date('2026-12-18T12:00:00.000Z');

function emptyPart(): NetPositionPart {
  return {
    deposits: 0, withdrawals: 0, withdrawalsInProgress: 0,
    cashBalance: 0, referralBalance: 0, creditChips: 0,
    bonus: { cashBonus: 0, otp: 0, rollOver: 0, other: 0 },
    commission: [], sharing: [], credit: [],
    directCreditPL: 0,
    unreadAgents: [],
  };
}

/** The owner's sheet, without GGR billing and expenses, plus the lines the design added. */
function examplePart(): NetPositionPart {
  return {
    ...emptyPart(),
    deposits: 25_000_000, withdrawals: 10_000_000, withdrawalsInProgress: 40_000,
    cashBalance: 300_000, referralBalance: 5_000, creditChips: 50_000,
    bonus: { cashBonus: 500_000, otp: 0, rollOver: 0, other: 0 },
    commission: [{ agentId: 'c1', username: 'comm1', total: 800_000, pending: 100_000 }],
    sharing: [{ agentId: 's1', username: 'share1', total: 600_000, pending: -20_000 }],
  };
}

describe('buildNetPosition', () => {
  it("the owner's example gives Net 14,455,000", () => {
    const n = buildNetPosition(examplePart(), now);
    assert.equal(n.net, 14_455_000);
    assert.equal(n.agentCommission, 800_000);
    assert.equal(n.agentCommissionPending, 100_000);
    assert.equal(n.sharingPL, 600_000);
    assert.equal(n.sharingPending, -20_000);
    assert.equal(n.asOf, now.toISOString());
    assert.deepEqual(n.leftOut, []);
  });

  it('chips and bonus never reach Net', () => {
    const base = buildNetPosition(examplePart(), now);
    const more = examplePart();
    more.creditChips += 1_000_000;
    more.bonus = { cashBonus: 1_500_000, otp: 1_000_000, rollOver: 1_000_000, other: 1_000_000 };
    const n = buildNetPosition(more, now);
    assert.equal(n.net, base.net);
    assert.equal(n.bonusReleased, n.bonusCash + n.bonusOtp + n.bonusRollOver + n.bonusOther);
    assert.equal(n.bonusReleased, 4_500_000);
    assert.equal(n.creditChips, 1_050_000);
  });

  it('negative agent lines subtract', () => {
    const base = buildNetPosition(examplePart(), now);
    const part = examplePart();
    part.credit = [{ agentId: 'k1', username: 'credit1', total: -70_000, pending: -5_000 }];
    const n = buildNetPosition(part, now);
    assert.equal(n.creditPL, -70_000);
    assert.equal(n.creditPending, -5_000);
    assert.equal(n.net, base.net - 70_000);
  });

  it('every counted line moves Net by its own sign', () => {
    const base = buildNetPosition(emptyPart(), now).net;
    const move = (patch: Partial<NetPositionPart>) => buildNetPosition({ ...emptyPart(), ...patch }, now).net - base;
    assert.equal(move({ deposits: 10 }), 10);
    assert.equal(move({ withdrawals: 10 }), -10);
    assert.equal(move({ withdrawalsInProgress: 10 }), -10);
    assert.equal(move({ cashBalance: 10 }), -10);
    assert.equal(move({ referralBalance: 10 }), -10);
    assert.equal(move({ commission: [{ agentId: 'a', username: 'a', total: 10, pending: 0 }] }), -10);
    assert.equal(move({ sharing: [{ agentId: 'a', username: 'a', total: 10, pending: 0 }] }), 10);
    assert.equal(move({ credit: [{ agentId: 'a', username: 'a', total: 10, pending: 0 }] }), 10);
    assert.equal(move({ directCreditPL: 10 }), 10);
  });

  it('empty part gives zeros and Net 0', () => {
    const n = buildNetPosition(emptyPart(), now);
    for (const [key, value] of Object.entries(n)) {
      if (typeof value === 'number') assert.equal(value, 0, key);
    }
    assert.deepEqual([n.commissionAgents, n.sharingAgents, n.creditAgents], [[], [], []]);
  });

  it('a missing agent row leaves the others', () => {
    const part = examplePart();
    part.sharing = [
      { agentId: 's1', username: 'share1', total: 600_000, pending: 0 },
      { agentId: 's2', username: 'share2', total: -100_000, pending: -100_000 },
    ];
    assert.equal(buildNetPosition(part, now).sharingPL, 500_000);
    part.sharing = part.sharing.slice(1);
    const n = buildNetPosition(part, now);
    assert.equal(n.sharingPL, -100_000);
    assert.deepEqual(n.sharingAgents.map((row) => row.agentId), ['s2']);
  });

  it('names the agents that could not be read', () => {
    assert.deepEqual(buildNetPosition(emptyPart(), now).unreadAgents, []);
    const n = buildNetPosition({ ...examplePart(), unreadAgents: ['share9 (Sharing)'] }, now);
    assert.deepEqual(n.unreadAgents, ['share9 (Sharing)']);
  });

  it('money is kept to cents', () => {
    const n = buildNetPosition({ ...emptyPart(), deposits: 0.1 + 0.2, withdrawals: 0.1 }, now);
    assert.equal(n.deposits, 0.3);
    assert.equal(n.net, 0.2);
  });
});

describe('getNetPosition', () => {
  /** Whitelabel a keeps rupees, b dollars (1 USD = 80 INR); the platform reports in rupees. */
  function deps(parts: Record<string, NetPositionPart | Error>): NetPositionDeps & { reads: string[] } {
    const reads: string[] = [];
    return {
      reads,
      whitelabels: async () => [{ id: 'a', name: 'Alpha Club' }, { id: 'b', name: 'Bravo Bet' }],
      currency: async (tenant) => (tenant === 'b' ? 'USD' : 'INR'),
      rate: async (code) => ({ INR: 80, USD: 1 } as Record<string, number>)[code],
      warn: () => {},
      part: async (tenant) => {
        reads.push(tenant);
        const p = parts[tenant];
        if (p instanceof Error) throw p;
        if (!p) throw new Error(`no part for ${tenant}`);
        return p;
      },
    };
  }

  it('one whitelabel reads only its own part', async () => {
    const d = deps({ a: examplePart() });
    const n = await getNetPosition({ tenant: 'a' }, now, d);
    assert.deepEqual(d.reads, ['a']);
    assert.equal(n.net, 14_455_000);
  });

  it('an empty tenant is not a scope', async () => {
    await assert.rejects(() => getNetPosition({ tenant: '' }, now, deps({})));
  });

  it("core mode adds whitelabels in the platform's currency", async () => {
    const b: NetPositionPart = {
      ...emptyPart(),
      deposits: 1_000, cashBalance: 100,
      sharing: [{ agentId: 'sb', username: 'shareB', total: -10, pending: -5 }],
    };
    const n = await getNetPosition({ tenant: undefined }, now, deps({ a: examplePart(), b }));
    assert.equal(n.deposits, 25_000_000 + 80_000);
    assert.equal(n.cashBalance, 300_000 + 8_000);
    assert.equal(n.sharingPL, 600_000 - 800);
    assert.equal(n.sharingPending, -20_000 - 400);
    assert.deepEqual(n.sharingAgents.map((row) => [row.agentId, row.total]), [['s1', 600_000], ['sb', -800]]);
    assert.equal(n.net, 14_455_000 + 80_000 - 8_000 - 800);
    assert.deepEqual(n.leftOut, []);
  });

  it('core mode names an unread agent with its whitelabel', async () => {
    const b: NetPositionPart = { ...emptyPart(), unreadAgents: ['shareB9 (Sharing)'] };
    const n = await getNetPosition({ tenant: undefined }, now, deps({ a: examplePart(), b }));
    assert.deepEqual(n.unreadAgents, ['Bravo Bet: shareB9 (Sharing)']);
  });

  it('core mode leaves out an unreadable whitelabel whole', async () => {
    const n = await getNetPosition({ tenant: undefined }, now, deps({ a: examplePart(), b: new Error('db down') }));
    assert.equal(n.deposits, 25_000_000);
    assert.equal(n.net, 14_455_000);
    assert.deepEqual(n.leftOut, ['Bravo Bet']);
  });
});

describe('memoizeByTenant', () => {
  it('reads a whitelabel once a minute, shares a read in flight and never keeps a failure', async () => {
    let clock = 0;
    let fail = false;
    const reads: string[] = [];
    const read = memoizeByTenant(async (tenant: string) => {
      reads.push(tenant);
      if (fail) throw new Error('db down');
      return `${tenant}${reads.length}`;
    }, 60_000, () => clock);
    assert.deepEqual(await Promise.all([read('a', now), read('a', now)]), ['a1', 'a1']);
    assert.equal(await read('b', now), 'b2');
    clock = 59_999;
    assert.equal(await read('a', now), 'a1');
    clock = 60_001;
    assert.equal(await read('a', now), 'a3');
    fail = true;
    clock = 200_000;
    await assert.rejects(() => read('a', now), /db down/);
    fail = false;
    assert.equal(await read('a', now), 'a5');
    assert.deepEqual(reads, ['a', 'b', 'a', 'a', 'a']);
  });
});

describe('the schema', () => {
  it('has every NetPosition field on Query.dashboardNetPosition', () => {
    const schema = buildSchema(typeDefs);
    const field = (schema.getQueryType() as GraphQLObjectType).getFields().dashboardNetPosition;
    assert.ok(field, 'Query.dashboardNetPosition exists');
    assert.ok(isNonNullType(field.type), 'it is non-null');
    assert.equal(field.args.length, 0, 'it takes no arguments: the card is all time');
    const type = getNamedType(field.type) as GraphQLObjectType;
    assert.equal(type.name, 'DashboardNetPosition');
    const expected = Object.keys(buildNetPosition(emptyPart(), now)).sort();
    assert.deepEqual(Object.keys(type.getFields()).sort(), expected);
    const agent = getNamedType(type.getFields().sharingAgents.type) as GraphQLObjectType;
    assert.deepEqual(Object.keys(agent.getFields()).sort(), ['agentId', 'pending', 'total', 'username']);
  });
});

describe('Query.dashboardNetPosition gate', () => {
  /** The resolver, loaded lazily: the resolver map pulls in most of the backend. */
  const resolver = async () => (await import('@src/domains/common/resolvers/queries.js')).commonQueryResolvers.dashboardNetPosition as
    (parent: unknown, args: unknown, ctx: unknown) => Promise<unknown>;

  it('refuses a caller without overview.dashboard:view', async () => {
    const run = await resolver();
    assert.equal(typeof run, 'function', 'the resolver exists');
    await assert.rejects(() => run(null, {}, { permissions: [], user: { type: 'admin' }, tenant: 'wl-a' }), /Forbidden/);
  });

  it('refuses an agent', async () => {
    const run = await resolver();
    assert.equal(typeof run, 'function', 'the resolver exists');
    const permissions = [{ domain: 'overview.dashboard', actions: ['view'] }];
    await assert.rejects(() => run(null, {}, { permissions, user: { type: 'agent', agentId: 'x' }, tenant: 'wl-a' }), /Forbidden/);
  });
});
