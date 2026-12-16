/**
 * The sports demo data for the demo whitelabel "Demo Club", as plain rows: three sports, five leagues, finished
 * events with results, two live ones and some upcoming, two markets each (match odds and bookmaker), and the
 * players' bets on them over the last 30 days. Pure and deterministic: the same `now` and players give the same
 * rows, and every id comes from a fixed name, so seedSportsDemo.ts can insert with ON CONFLICT DO NOTHING and a
 * second run adds nothing.
 */
import { createHash } from 'node:crypto'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const MIN = 60_000

export type Side = 'back' | 'lay'
export type Phase = 'settled' | 'live' | 'upcoming'

export interface DemoPlayer { id: number; createdAt: number }
export interface DemoSport { id: string; code: string; name: string; sort: number }
export interface DemoLeague { id: string; sportId: string; code: string; name: string; sort: number }
export interface DemoEvent { id: string; leagueId: string; sportId: string; code: string; name: string; startTime: number; phase: Phase; settledAt: number | null }
export interface DemoRunner { id: string; code: string; name: string; sort: number; price: number }
export interface DemoMarket { id: string; eventId: string; code: string; name: string; type: 'match_odds' | 'bookmaker'; runners: DemoRunner[]; winnerId: string | null }
export interface DemoBet {
  id: string; userId: number; sportId: string; leagueId: string; eventId: string; marketId: string; runnerId: string
  selectionId: string; side: Side; price: number; stake: number; liability: number; oddsSize: number | null
  status: 'matched' | 'won' | 'lost'; pl: number | null; createdAt: number; settledAt: number | null
}
export interface DemoResult { id: string; sportId: string; leagueId: string; eventId: string; marketId: string; marketType: 'exchange' | 'bookmaker'; runnerId: string; selectionName: string; declaredAt: number; idempotencyKey: string }
export interface SportsDemoPlan { sports: DemoSport[]; leagues: DemoLeague[]; events: DemoEvent[]; markets: DemoMarket[]; bets: DemoBet[]; results: DemoResult[] }

/** A uuid fixed by its name. */
export function demoId(name: string): string {
  const h = createHash('md5').update(`demo-sports:${name}`).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`
}

const r2 = (x: number) => Math.round(x * 100) / 100

/** A matched bet's P/L once settled: back wins stake x (price - 1) and loses the stake; lay wins the stake and loses its liability. */
export function betPl(side: Side, price: number, stake: number, won: boolean): number {
  if (side === 'back') return won ? r2(stake * (price - 1)) : -stake
  return won ? stake : -r2(stake * (price - 1))
}

function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const CATALOG = [
  { code: 'cricket', name: 'Cricket', draw: false, leagues: [
    { code: 't20-cup', name: 'T20 Premier Cup', teams: ['Mumbai Mavericks', 'Delhi Dynamos', 'Chennai Chargers', 'Kolkata Knights', 'Jaipur Royals', 'Pune Panthers'] },
    { code: 'odi-series', name: 'One-Day Series', teams: ['India A', 'Australia A', 'England Lions', 'South Africa A'] },
  ] },
  { code: 'football', name: 'Football', draw: true, leagues: [
    { code: 'premier-division', name: 'Premier Division', teams: ['Riverside United', 'Northgate City', 'Harbour Rovers', 'Eastfield Athletic', 'Kingsbridge FC', 'Westbury Wanderers'] },
    { code: 'champions-cup', name: 'Champions Cup', teams: ['Atletico Sierra', 'Sporting Lumen', 'Real Costa', 'FC Nordwind'] },
  ] },
  { code: 'tennis', name: 'Tennis', draw: false, leagues: [
    { code: 'open-series', name: 'Open Series', teams: ['A. Mehta', 'R. Novak', 'L. Garcia', 'T. Okafor', 'J. Lindqvist', 'K. Sato'] },
  ] },
] as const

/** Live events: league code -> hours since kick-off. */
const LIVE: Record<string, number> = { 't20-cup': 1.5, 'premier-division': 0.75 }
const SETTLED_PER_LEAGUE = 6
const UPCOMING_PER_LEAGUE = 2
const STAKES = [100, 200, 250, 500, 500, 1000, 1000, 1500, 2000, 2500, 5000]

/** The whole plan. `players` are Demo Club's players with their sign-up instants; `now` is the run's instant. */
export function planSportsDemo(now: number, players: readonly DemoPlayer[]): SportsDemoPlan {
  const R = rng(7)
  const pick = <T>(list: readonly T[]): T => list[Math.floor(R() * list.length)]
  const plan: SportsDemoPlan = { sports: [], leagues: [], events: [], markets: [], bets: [], results: [] }
  const bettors = players.filter((_, i) => i % 3 === 0)
  const since = now - 30 * DAY + HOUR

  CATALOG.forEach((sport, s) => {
    const sportId = demoId(`sport:${sport.code}`)
    plan.sports.push({ id: sportId, code: `demo-${sport.code}`, name: sport.name, sort: s + 1 })
    sport.leagues.forEach((league, l) => {
      const leagueId = demoId(`league:${league.code}`)
      plan.leagues.push({ id: leagueId, sportId, code: `demo-${league.code}`, name: league.name, sort: l + 1 })
      const starts: Array<{ phase: Phase; start: number }> = []
      for (let i = 0; i < SETTLED_PER_LEAGUE; i++) starts.push({ phase: 'settled', start: now - (2 + i * 4.5 + l + s) * DAY + 14 * HOUR })
      if (LIVE[league.code]) starts.push({ phase: 'live', start: now - LIVE[league.code] * HOUR })
      for (let i = 0; i < UPCOMING_PER_LEAGUE; i++) starts.push({ phase: 'upcoming', start: now + (6 + i * 30 + l * 5) * HOUR })
      starts.forEach(({ phase, start }, e) => {
        const home = league.teams[(e * 2 + s) % league.teams.length]
        const away = league.teams[(e * 2 + s + 1 + Math.floor(e / league.teams.length)) % league.teams.length]
        const code = `demo-${league.code}-${e + 1}`
        const eventId = demoId(`event:${code}`)
        const startTime = Math.round(start / MIN) * MIN
        const settledAt = phase === 'settled' ? startTime + 3 * HOUR : null
        plan.events.push({ id: eventId, leagueId, sportId, code, name: `${home} v ${away}`, startTime, phase, settledAt })
        planEvent({ plan, R, pick, now, since, bettors, sportId, leagueId, eventId, code, phase, startTime, settledAt, names: sport.draw ? [home, away, 'The Draw'] : [home, away] })
      })
    })
  })
  return plan
}

interface EventArgs {
  plan: SportsDemoPlan; R: () => number; pick: <T>(list: readonly T[]) => T; now: number; since: number
  bettors: readonly DemoPlayer[]; sportId: string; leagueId: string; eventId: string; code: string
  phase: Phase; startTime: number; settledAt: number | null; names: readonly string[]
}

/** One event's two markets, their result when finished, and its bets. */
function planEvent(a: EventArgs) {
  const { plan, R, pick } = a
  // Odds with a 5% overround; the winner is drawn from the true chances (the book's, less the margin).
  const weights = a.names.map((_, i) => (i === 2 ? 0.27 : 0.3 + R() * 0.4))
  const total = weights.reduce((x, y) => x + y, 0)
  const chances = weights.map((w) => w / total)
  const prices = chances.map((c) => Math.max(1.05, r2(1 / (c * 1.05))))
  let winner = -1
  if (a.phase === 'settled') {
    let x = R()
    winner = 0
    while (winner < chances.length - 1 && x > chances[winner]) { x -= chances[winner]; winner++ }
  }
  const markets = (['match_odds', 'bookmaker'] as const).map((type) => {
    const code = `${a.code}-${type === 'match_odds' ? 'mo' : 'bm'}`
    const id = demoId(`market:${code}`)
    const runners = a.names.map((name, i) => ({ id: demoId(`runner:${code}:${i + 1}`), code: `${i + 1}`, name, sort: i + 1, price: prices[i] }))
    const market: DemoMarket = { id, eventId: a.eventId, code, name: type === 'match_odds' ? 'Match Odds' : 'Bookmaker', type, runners, winnerId: winner >= 0 ? runners[winner].id : null }
    plan.markets.push(market)
    if (a.settledAt !== null) {
      plan.results.push({ id: demoId(`result:${code}`), sportId: a.sportId, leagueId: a.leagueId, eventId: a.eventId, marketId: id,
        marketType: type === 'match_odds' ? 'exchange' : 'bookmaker', runnerId: runners[winner].id, selectionName: runners[winner].name,
        declaredAt: a.settledAt, idempotencyKey: `demo-sports:${code}` })
    }
    return market
  })

  const count = a.phase === 'settled' ? 24 + Math.floor(R() * 22) : a.phase === 'live' ? 18 + Math.floor(R() * 10) : 5 + Math.floor(R() * 7)
  const from = a.phase === 'upcoming' ? a.now - 18 * HOUR : a.startTime - 36 * HOUR
  const to = a.phase === 'settled' ? a.startTime + 90 * MIN : a.now - 2 * MIN
  for (let i = 0; i < count; i++) {
    const createdAt = Math.round(Math.max(from, a.since) + R() * (to - Math.max(from, a.since)))
    const joined = a.bettors.filter((p) => p.createdAt < createdAt)
    const market = R() < 0.7 ? markets[0] : markets[1]
    const runnerIndex = Math.floor(R() * market.runners.length)
    const runner = market.runners[runnerIndex]
    const side: Side = market.type === 'match_odds' && R() < 0.2 ? 'lay' : 'back'
    const stake = pick(STAKES)
    if (!joined.length || createdAt > a.now) continue
    const won = winner < 0 ? null : (runnerIndex === winner) === (side === 'back')
    plan.bets.push({
      id: demoId(`bet:${a.code}:${i + 1}`), userId: pick(joined).id, sportId: a.sportId, leagueId: a.leagueId, eventId: a.eventId,
      marketId: market.id, runnerId: runner.id, selectionId: runner.code, side, price: runner.price, stake,
      liability: side === 'back' ? stake : r2(stake * (runner.price - 1)),
      oddsSize: market.type === 'bookmaker' ? Math.round((runner.price - 1) * 100) : null,
      status: won === null ? 'matched' : won ? 'won' : 'lost', pl: won === null ? null : betPl(side, runner.price, stake, won),
      createdAt, settledAt: won === null ? null : a.settledAt,
    })
  }
}
