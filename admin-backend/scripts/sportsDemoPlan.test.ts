import assert from 'node:assert/strict'
import { test } from 'node:test'
import { betPl, planSportsDemo } from './sportsDemoPlan.js'

const NOW = Date.parse('2026-12-16T10:00:00.000Z')
const DAY = 86_400_000
const players = Array.from({ length: 120 }, (_, i) => ({ id: 1000 + i, createdAt: NOW - 40 * DAY + i * 3_600_000 }))

test('a bet pays as the exchange does: back wins stake x (price - 1), lay wins the stake, each loses what it risked', () => {
  assert.equal(betPl('back', 2.5, 200, true), 300)
  assert.equal(betPl('back', 2.5, 200, false), -200)
  assert.equal(betPl('lay', 2.5, 200, true), 200)
  assert.equal(betPl('lay', 2.5, 200, false), -300)
})

test('plans live, upcoming and settled events, and bets only on what exists, by players who had signed up', () => {
  const plan = planSportsDemo(NOW, players)
  const events = plan.events
  assert.ok(events.some((e) => e.phase === 'live' && e.startTime <= NOW && e.startTime > NOW - 6 * 3_600_000))
  assert.ok(events.some((e) => e.phase === 'upcoming' && e.startTime > NOW))
  assert.ok(events.filter((e) => e.phase === 'settled').every((e) => e.startTime > NOW - 30 * DAY && e.settledAt! <= NOW))
  const runners = new Set(plan.markets.flatMap((m) => m.runners.map((r) => r.id)))
  const joined = new Map(players.map((p) => [p.id, p.createdAt]))
  for (const bet of plan.bets) {
    assert.ok(runners.has(bet.runnerId))
    assert.ok(bet.createdAt >= joined.get(bet.userId)! && bet.createdAt <= NOW)
    assert.ok(bet.createdAt > NOW - 30 * DAY)
  }
  assert.ok(plan.bets.length > 500)
})

test('settles only finished events: their bets are won or lost with P/L, the others stay matched with a liability', () => {
  const plan = planSportsDemo(NOW, players)
  const phase = new Map(plan.events.map((e) => [e.id, e.phase]))
  for (const bet of plan.bets) {
    const liability = bet.side === 'back' ? bet.stake : Math.round(bet.stake * (bet.price - 1) * 100) / 100
    assert.equal(bet.liability, liability)
    if (phase.get(bet.eventId) === 'settled') {
      assert.ok(bet.status === 'won' || bet.status === 'lost')
      assert.equal(bet.pl, betPl(bet.side, bet.price, bet.stake, bet.status === 'won'))
    } else {
      assert.equal(bet.status, 'matched')
      assert.equal(bet.pl, null)
    }
  }
  assert.equal(plan.results.length, plan.markets.filter((m) => phase.get(m.eventId) === 'settled').length)
})

test('is the same plan on a re-run: the same ids, so a second run adds nothing', () => {
  const ids = (plan: ReturnType<typeof planSportsDemo>) => [...plan.events, ...plan.markets, ...plan.bets, ...plan.results].map((row) => row.id)
  assert.deepEqual(ids(planSportsDemo(NOW, players)), ids(planSportsDemo(NOW, players)))
})
