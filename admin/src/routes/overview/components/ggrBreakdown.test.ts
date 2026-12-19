/**
 * The NGR Breakdown card's lines (owner 2026-12-19, the client's sheet): each product's settled bets (casino and
 * matka: cash and bonus wallet; sports: cash) and what was paid back on them, shown as a deduction, then the GGR on
 * bonus-type bets, down to NGR. Bets less wins is the GGR card; less the bonus-type bets it is the NGR card. A
 * switched-off product keeps its lines while its bets still count, without a list to open.
 */
import { describe, test } from 'vitest'
import assert from 'node:assert/strict'
import { ggrBreakdownLines } from './ggrBreakdown'

/* The sheet in small: casino 1000 cash + 300 bonus staked, GGR 150 cash + 50 bonus; sports 800 / 60; matka 400
   (every wallet) / 30 cash + 10 bonus. GGR = 200 + 60 + 40 = 300; bonus-type bets 60; NGR = 240. */
const KPIS = {
  ggr: 300, ngr: 240, bonusGGR: 60,
  casinoTurnover: 1000, casinoBonusTurnover: 300, casinoGGR: 150, casinoBonusGGR: 50,
  sportsTurnover: 800, sportsGGR: 60,
  matkaTurnover: 400, matkaGGR: 30, matkaBonusGGR: 10,
}
const ALL = ['sports', 'casino', 'matka'] as const

describe('ggrBreakdownLines', () => {
  test('the sheet\'s order: bets, then wins, then the bonus-type bets, then NGR', () => {
    const lines = ggrBreakdownLines(KPIS, ALL, true)
    assert.deepEqual(lines.map((line) => [line.label, line.value]), [
      ['Total Casino Bets (Cash + All Bonus Type)', 1300],
      ['Total Sports Bets', 800],
      ['Total Matka Bets (Cash + Bonus)', 400],
      ['Total Casino Wins', 1100],
      ['Total Sports Wins', 740],
      ['Total Matka Wins', 360],
      ['All Bonus Type Bets', 60],
      ['Net Gaming Revenue (NGR)', 240],
    ])
    assert.deepEqual(lines.map((line) => line.kind), ['bets', 'bets', 'bets', 'wins', 'wins', 'wins', 'bonus', 'total'])
  })

  test('bets less wins is the GGR card; less the bonus-type bets it is the NGR card', () => {
    const lines = ggrBreakdownLines(KPIS, ALL, true)
    const sum = (kind: string) => lines.filter((line) => line.kind === kind).reduce((total, line) => total + line.value, 0)
    assert.equal(sum('bets') - sum('wins'), KPIS.ggr)
    assert.equal(sum('bets') - sum('wins') - sum('bonus'), lines.find((line) => line.kind === 'total')?.value)
  })

  test('each line opens its own list; the bonus line Bonus bets, NGR the NGR list', () => {
    const drills = ggrBreakdownLines(KPIS, ALL, true).map((line) => line.drill)
    assert.deepEqual(drills, [
      { kind: 'ggr_bets', arg: 'casino' },
      { kind: 'ggr_bets', arg: 'sports' },
      { kind: 'ggr_bets', arg: 'matka' },
      { kind: 'ggr_wins', arg: 'casino' },
      { kind: 'ggr_wins', arg: 'sports' },
      { kind: 'ggr_wins', arg: 'matka' },
      { kind: 'bonus_ggr' },
      { kind: 'net_ggr', title: 'NGR' },
    ])
  })

  test('a switched-off product with no bets has no lines', () => {
    const k = { ...KPIS, matkaTurnover: 0, matkaGGR: 0, matkaBonusGGR: 0, ggr: 260, bonusGGR: 50, ngr: 210 }
    assert.deepEqual(ggrBreakdownLines(k, ['sports', 'casino'], true).map((line) => line.label), [
      'Total Casino Bets (Cash + All Bonus Type)', 'Total Sports Bets', 'Total Casino Wins', 'Total Sports Wins',
      'All Bonus Type Bets', 'Net Gaming Revenue (NGR)',
    ])
  })

  test('a switched-off product whose bets still count keeps its lines, with no list to open', () => {
    const matka = ggrBreakdownLines(KPIS, ['sports', 'casino'], true).filter((line) => line.product === 'matka')
    assert.deepEqual(matka.map((line) => [line.label, line.value, line.drill]), [
      ['Total Matka Bets (Cash + Bonus)', 400, undefined],
      ['Total Matka Wins', 360, undefined],
    ])
  })

  test('with bonuses off the bonus line goes, unless bonus bets made before still count', () => {
    const none = { ...KPIS, casinoBonusTurnover: 0, casinoBonusGGR: 0, matkaBonusGGR: 0, bonusGGR: 0, ggr: 240 }
    assert.ok(!ggrBreakdownLines(none, ALL, false).some((line) => line.kind === 'bonus'))
    assert.ok(ggrBreakdownLines(KPIS, ALL, false).some((line) => line.kind === 'bonus'))
  })

  test('missing figures count as 0', () => {
    assert.deepEqual(ggrBreakdownLines({}, ALL, true).map((line) => line.value), [0, 0, 0, 0, 0, 0, 0, 0])
  })
})
