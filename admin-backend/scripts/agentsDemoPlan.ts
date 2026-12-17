/**
 * The agents demo data for "Demo Club" as plain rows: 12 agents (COMMISSION / SHARING / CREDIT) in a tree of 3 levels,
 * one suspended, two created in the last 7 days; which existing players sit under which agent; chip balances of the
 * credit agents; a few settlements. Pure and deterministic. Commission lines are NOT planned here: the seed derives
 * them in SQL from the agents' players' real demo bets, so they never contradict the bet figures.
 */
import { createHash } from 'node:crypto'
import { DAY } from './dashboardDemoPlan.js'

export type Scheme = 'COMMISSION' | 'SHARING' | 'CREDIT'
export interface DemoAgent {
  key: string; username: string; scheme: Scheme; parent: string | null; level: number; status: 'ACTIVE' | 'SUSPENDED'
  ageDays: number; chips: number; rate: number // rate: commission rate or share rate (0 for credit)
}

export const AGENTS: readonly DemoAgent[] = [
  { key: 'rajan', username: 'demo_ag_rajan', scheme: 'COMMISSION', parent: null, level: 0, status: 'ACTIVE', ageDays: 40, chips: 0, rate: 0.2 },
  { key: 'meera', username: 'demo_ag_meera', scheme: 'SHARING', parent: null, level: 0, status: 'ACTIVE', ageDays: 38, chips: 0, rate: 0.3 },
  { key: 'sunil', username: 'demo_ag_sunil', scheme: 'CREDIT', parent: null, level: 0, status: 'ACTIVE', ageDays: 35, chips: 500000, rate: 0 },
  { key: 'priya', username: 'demo_ag_priya', scheme: 'CREDIT', parent: null, level: 0, status: 'ACTIVE', ageDays: 30, chips: 300000, rate: 0 },
  { key: 'kiran', username: 'demo_ag_kiran', scheme: 'COMMISSION', parent: null, level: 0, status: 'ACTIVE', ageDays: 4, chips: 0, rate: 0.15 },
  { key: 'arjun', username: 'demo_ag_arjun', scheme: 'COMMISSION', parent: 'rajan', level: 1, status: 'ACTIVE', ageDays: 25, chips: 0, rate: 0.12 },
  { key: 'neha', username: 'demo_ag_neha', scheme: 'SHARING', parent: 'meera', level: 1, status: 'ACTIVE', ageDays: 22, chips: 0, rate: 0.2 },
  { key: 'vivek', username: 'demo_ag_vivek', scheme: 'CREDIT', parent: 'sunil', level: 1, status: 'ACTIVE', ageDays: 20, chips: 120000, rate: 0 },
  { key: 'zoya', username: 'demo_ag_zoya', scheme: 'CREDIT', parent: 'priya', level: 1, status: 'SUSPENDED', ageDays: 18, chips: 60000, rate: 0 },
  { key: 'dev', username: 'demo_ag_dev', scheme: 'COMMISSION', parent: 'arjun', level: 2, status: 'ACTIVE', ageDays: 2, chips: 0, rate: 0.08 },
  { key: 'isha', username: 'demo_ag_isha', scheme: 'SHARING', parent: 'neha', level: 2, status: 'ACTIVE', ageDays: 12, chips: 0, rate: 0.1 },
  { key: 'om', username: 'demo_ag_om', scheme: 'CREDIT', parent: 'vivek', level: 2, status: 'ACTIVE', ageDays: 9, chips: 40000, rate: 0 },
]

/** Share of the players each agent gets (the rest of the 40 % "under an agent" is split by these weights). */
const WEIGHTS: ReadonlyArray<readonly [string, number]> = [
  ['rajan', 14], ['meera', 12], ['sunil', 13], ['priya', 9], ['kiran', 4], ['arjun', 9], ['neha', 7], ['vivek', 8], ['zoya', 3], ['dev', 3], ['isha', 5], ['om', 4],
]
export const SHARE_UNDER_AGENTS = 0.42

/** The agent key a player sits under, or null for a direct player; fixed by the player id alone, so reruns agree. */
export function agentOfPlayer(playerId: number): string | null {
  const h = parseInt(createHash('md5').update(`demo-agents:${playerId}`).digest('hex').slice(0, 8), 16)
  if ((h % 1000) / 1000 >= SHARE_UNDER_AGENTS) return null
  const total = WEIGHTS.reduce((s, [, w]) => s + w, 0)
  let x = ((h >>> 10) % 10000) / 10000 * total
  for (const [k, w] of WEIGHTS) if ((x -= w) < 0) return k
  return WEIGHTS[WEIGHTS.length - 1][0]
}

export interface DemoSettlement { key: string; agent: string; direction: 'FROM_AGENT' | 'TO_AGENT'; amount: number; ageDays: number; notes: string }
export const SETTLEMENTS: readonly DemoSettlement[] = [
  { key: 's1', agent: 'sunil', direction: 'FROM_AGENT', amount: 25000, ageDays: 6, notes: 'Weekly P/L settled in cash' },
  { key: 's2', agent: 'priya', direction: 'TO_AGENT', amount: 8000, ageDays: 5, notes: 'Players won, paid out' },
  { key: 's3', agent: 'sunil', direction: 'FROM_AGENT', amount: 12000, ageDays: 2, notes: 'Part settlement' },
  { key: 's4', agent: 'vivek', direction: 'FROM_AGENT', amount: 6500, ageDays: 1, notes: 'Settled via UPI' },
]

/** Commission windows, in days after the demo's first day: [0,6) and [6,10). */
export const WINDOWS: ReadonlyArray<readonly [number, number]> = [[0, 6], [6, 10]]
export const windowMs = (firstDay: number): Array<[number, number]> => WINDOWS.map(([a, b]) => [firstDay + a * DAY, firstDay + b * DAY])
