import { describe, test } from 'vitest'
import assert from 'node:assert/strict'
import type { BookEntry } from './bookCalculator'
import type { BookViewContext } from './bookCalculator'
import { betsUnderAgent, downlineBookRows, playerAgents, subAgentsWithBets } from './bookDownline'

// An agent's book row opens its downline (owner 2026-12-14): the agent's own players one by one, each sub-agent as
// one row rolled up from its whole subtree, every figure at the cut the agent's row used, so the downline adds up
// to the row it came from.
const entry = (userId: string, agentId: string | undefined, netPL: number): BookEntry => ({
  userId, userName: userId.toUpperCase(), netPL, agentId, agentCut: 0, agentRate: 0, grossProfit: 0, grossLoss: 0,
})
// master has the players p1 and p2, and two sub-agents: sub1 (whose own sub-agent is deep) and sub2.
const downline: BookViewContext = {
  directChildAgentIds: ['sub1', 'sub2'],
  getDescendantsOf: id => ({ sub1: ['sub1', 'deep'], sub2: ['sub2'] } as Record<string, string[]>)[id] ?? [id],
  getAgentInfo: id => ({ sub1: { username: 'Sub One', schemeType: 'SHARING', rate: 40 }, sub2: { username: 'Sub Two', schemeType: 'COMMISSION', rate: 2 } } as Record<string, { username: string; schemeType: string; rate: number }>)[id] ?? null,
}
// Two selections; each list is one selection's player entries.
const entriesBySelection: BookEntry[][] = [
  [entry('p1', 'master', 100), entry('p2', 'master', -40), entry('p3', 'sub1', 30), entry('p4', 'deep', 20), entry('p5', 'sub2', -10), entry('x', 'other', 999)],
  [entry('p1', 'master', -50), entry('p2', 'master', 60), entry('p3', 'sub1', -15), entry('p4', 'deep', -5), entry('p5', 'sub2', 25), entry('x', 'other', -999)],
]

describe('downlineBookRows', () => {
  test('lists the agent’s own players, then one rolled-up row per sub-agent, and leaves other agents out', () => {
    const rows = downlineBookRows({ entriesBySelection, focusAgentId: 'master', downline, cutRate: 50 })
    assert.deepEqual(rows.map(row => [row.key, row.name, row.isAgent, row.playerCount ?? null]), [
      ['player-p1', 'P1', false, null],
      ['player-p2', 'P2', false, null],
      ['agent-sub1', 'Sub One', true, 2],
      ['agent-sub2', 'Sub Two', true, 1],
    ])
    const sub1 = rows.find(row => row.key === 'agent-sub1')!
    // p3 + p4 (deep is under sub1): gross 50 and -20, net at the 50% cut
    assert.deepEqual(sub1.selections, [{ withoutCut: 50, withCut: 25 }, { withoutCut: -20, withCut: -10 }])
    assert.equal(sub1.agentScheme, 'SHARING')
    assert.equal(sub1.agentRate, 40)
    assert.equal(sub1.agentId, 'sub1')
  })

  test('the downline adds up to the agent’s own row', () => {
    const rows = downlineBookRows({ entriesBySelection, focusAgentId: 'master', downline, cutRate: 50 })
    const sum = (index: number) => rows.reduce((total, row) => total + row.selections[index].withoutCut, 0)
    // everything under master: 100 - 40 + 30 + 20 - 10 and -50 + 60 - 15 - 5 + 25
    assert.equal(sum(0), 100)
    assert.equal(sum(1), 15)
  })

  test('a null cut shows the house side, as the agent row does for the platform view', () => {
    const rows = downlineBookRows({ entriesBySelection, focusAgentId: 'master', downline, cutRate: null })
    assert.deepEqual(rows.find(row => row.key === 'player-p1')!.selections[0], { withoutCut: -100, withCut: -100 })
  })

  test('a bet without agent info takes the agent the player’s other bets name', () => {
    const entries: BookEntry[][] = [[entry('p1', undefined, 100)], [entry('p1', undefined, -50)]]
    const rows = downlineBookRows({ entriesBySelection: entries, focusAgentId: 'master', downline, cutRate: 50, agentOfUser: new Map([['p1', 'master']]) })
    assert.deepEqual(rows.map(row => row.key), ['player-p1'])
    assert.deepEqual(rows[0].selections, [{ withoutCut: 100, withCut: 50 }, { withoutCut: -50, withCut: -25 }])
  })

  test('a sub-agent with no name in the downline falls back to the bet’s agent name', () => {
    const entries: BookEntry[][] = [[{ ...entry('p9', 'sub3', 10), agentName: 'Third' }]]
    const rows = downlineBookRows({ entriesBySelection: entries, focusAgentId: 'master', downline: { ...downline, directChildAgentIds: ['sub3'] }, cutRate: 50 })
    assert.deepEqual(rows.map(row => [row.key, row.name]), [['agent-sub3', 'Third']])
  })
})

// The fancy position book has no player rows to open, so an agent chip scopes the chart to that agent's downline.
describe('fancy downline scope', () => {
  const bets = [
    { id: '1', userId: 'p1', agentInfo: { agentId: 'master' } },
    { id: '2', userId: 'p1' }, // the same player, a bet without agent info
    { id: '3', userId: 'p3', agentInfo: { agentId: 'deep' } },
    { id: '4', userId: 'p5', agentInfo: { agentId: 'sub2' } },
    { id: '5', userId: 'x', agentInfo: { agentId: 'other' } },
    { id: '6', userId: 'direct' },
  ]

  test('a player’s agent comes from any of the player’s bets', () => {
    assert.deepEqual([...playerAgents(bets)], [['p1', 'master'], ['p3', 'deep'], ['p5', 'sub2'], ['x', 'other']])
  })

  test('the bets under an agent are its own players’ and its whole downline’s, bets without agent info included', () => {
    assert.deepEqual(betsUnderAgent(bets, 'master', downline).map(bet => bet.id), ['1', '2', '3', '4'])
    assert.deepEqual(betsUnderAgent(bets, 'sub1', { directChildAgentIds: [], getDescendantsOf: id => [id] }).map(bet => bet.id), [])
  })

  test('only sub-agents with bets under them are offered', () => {
    const agents = playerAgents(bets)
    assert.deepEqual(subAgentsWithBets(downline, agents), ['sub1', 'sub2'])
    assert.deepEqual(subAgentsWithBets(downline, new Map([['p5', 'sub2']])), ['sub2'])
  })
})
