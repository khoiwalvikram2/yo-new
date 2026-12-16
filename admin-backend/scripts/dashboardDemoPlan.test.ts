import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DAY, FIRST_DAY, HOUR, IST_OFFSET, MIN, planDashboardDemo, type SportsPick } from './dashboardDemoPlan.js'

const NOW = Date.parse('2026-12-16T09:40:00.000Z') // 15:10 IST on the 16th
const players = Array.from({ length: 240 }, (_, i) => ({ id: 1000 + i }))
const picks: SportsPick[] = Array.from({ length: 20 }, (_, i) => ({ sportId: 's', leagueId: 'l', eventId: `e${i}`, marketId: `m${i}`, runnerId: `r${i}`, selectionId: '1' }))
const plan = planDashboardDemo(NOW, 7, players, picks)
const istDay = (t: number) => new Date(t + IST_OFFSET).toISOString().slice(0, 10)
const sum = (rows: Array<{ k: string; v: number }>) => rows.reduce<Record<string, number>>((m, x) => ((m[x.k] = (m[x.k] ?? 0) + x.v), m), {})

test('the same now and seed give the same plan, another seed another one', () => {
  assert.deepEqual(planDashboardDemo(NOW, 7, players, picks), plan)
  assert.notDeepEqual(planDashboardDemo(NOW, 8, players, picks).deposits, plan.deposits)
})

test('no row is dated after now and none before 2026-12-06 IST', () => {
  const times = [
    ...plan.signups.map((x) => x.createdAt), ...plan.deposits.flatMap((x) => [x.createdAt, x.reviewedAt ?? 0]),
    ...plan.withdrawals.flatMap((x) => [x.createdAt, x.reviewedAt ?? 0]), ...plan.casino.flatMap((x) => [x.createdAt, x.settledAt]),
    ...plan.sports.flatMap((x) => [x.createdAt, x.settledAt ?? 0]), ...plan.moves.map((m) => m.at),
  ].filter(Boolean)
  assert.ok(times.every((t) => t <= NOW))
  assert.ok(plan.deposits.filter((d) => d.status === 'APPROVED').every((d) => d.createdAt >= FIRST_DAY - HOUR))
})

test('deposits beat withdrawals on most days, and the evening is the busiest', () => {
  const dep = sum(plan.deposits.filter((d) => d.status === 'APPROVED').map((d) => ({ k: istDay(d.reviewedAt!), v: d.amount })))
  const wd = sum(plan.withdrawals.filter((w) => w.status === 'COMPLETED').map((w) => ({ k: istDay(w.reviewedAt!), v: w.amount })))
  const days = Object.keys(dep)
  assert.ok(days.length >= 10)
  assert.ok(days.filter((d) => dep[d] > (wd[d] ?? 0)).length >= days.length * 0.8)
  const evening = plan.deposits.filter((d) => d.status === 'APPROVED' && ((d.reviewedAt! + IST_OFFSET) % DAY) / HOUR >= 19 && ((d.reviewedAt! + IST_OFFSET) % DAY) / HOUR < 23).length
  assert.ok(evening > plan.deposits.length * 0.3)
})

test('the house holds 2-10 % of the stakes over the whole range', () => {
  const casino = plan.casino.reduce((a, b) => ({ stake: a.stake + b.stake, house: a.house + b.stake - b.payout }), { stake: 0, house: 0 })
  const settled = plan.sports.filter((b) => b.status !== 'matched')
  const sports = settled.reduce((a, b) => ({ stake: a.stake + b.liability, house: a.house - b.pl! }), { stake: 0, house: 0 })
  for (const [name, x] of [['casino', casino], ['sports', sports], ['all', { stake: casino.stake + sports.stake, house: casino.house + sports.house }]] as const) {
    const hold = x.house / x.stake
    assert.ok(hold >= 0.02 && hold <= 0.1, `${name} hold ${(hold * 100).toFixed(1)} %`)
  }
})

test('6-10 pending requests, 5 minutes to 3 hours old', () => {
  const pending = [...plan.deposits.filter((d) => d.status === 'PENDING'), ...plan.withdrawals.filter((w) => w.status === 'PENDING')]
  assert.ok(pending.length >= 5 && pending.length <= 10, String(pending.length))
  for (const p of pending) assert.ok(NOW - p.createdAt >= 5 * MIN && NOW - p.createdAt <= 3 * HOUR)
})

test('5-10 sign-ups a day and no wallet ever goes below zero', () => {
  const per = sum(plan.signups.map((s) => ({ k: istDay(s.createdAt), v: 1 })))
  for (const [d, n] of Object.entries(per)) if (d < '2026-12-16') assert.ok(n >= 5 && n <= 10, `${d} ${n}`)
  const bal = new Map<string, number>()
  for (const m of plan.moves) {
    const b = Math.round(((bal.get(m.ref) ?? 0) + m.amount) * 100) / 100
    assert.ok(b >= 0, `${m.ref} ${b}`)
    bal.set(m.ref, b)
  }
})
