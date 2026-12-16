/**
 * dashboardWhitelabels (dashboard rethink): one row per whitelabel for "All whitelabels" mode, money taken into the
 * platform's currency, a whitelabel that cannot be read left out and named, rows sorted by NGR. Readers are stand-ins.
 *   node --test --import tsx src/services/__tests__/dashboardWhitelabels.test.ts
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { getDashboardWhitelabels, type WhitelabelsDeps, type WhitelabelFigures } from '../dashboardWhitelabelsService.js'

const range = { dateFrom: '2026-12-01T18:30:00.000Z', dateTo: '2026-12-02T18:29:59.999Z' }
const now = new Date('2026-12-16T12:00:00.000Z')
const close = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a} vs ${b}`)

const figures = (unit: number, players: number): WhitelabelFigures => ({
  ngr: unit, ggr: 2 * unit, turnover: 10 * unit, ngrPrevious: unit / 2, activePlayers: players,
  pendingWithdrawals: players, pendingWithdrawalAmount: 3 * unit,
})

function deps(failing: string[] = []): { deps: WhitelabelsDeps; windows: Array<{ tenant: string; from: string; to: string; previousFrom: string }> } {
  const windows: Array<{ tenant: string; from: string; to: string; previousFrom: string }> = []
  const own: Record<string, WhitelabelFigures> = { usd: figures(100, 4), inr: figures(10_000, 7), bad: figures(1, 1) }
  return {
    windows,
    deps: {
      whitelabels: async () => [{ id: 'usd', name: 'Dollar Club' }, { id: 'inr', name: 'Rupee Club' }, { id: 'bad', name: 'Broken Club' }],
      // The platform reports in dollars; INR's rate makes its factor 0.012.
      currency: async (tenant) => ({ default: 'USD', usd: 'USD', inr: 'INR', bad: 'USD' } as Record<string, string>)[tenant],
      rate: async (code) => ({ USD: 1, INR: 1 / 0.012 } as Record<string, number>)[code],
      warn: () => {},
      read: async (tenant, w) => {
        windows.push({ tenant, from: w.from.toISOString(), to: w.to.toISOString(), previousFrom: w.previousFrom.toISOString() })
        if (failing.includes(tenant)) throw new Error('Unavailable')
        return own[tenant]
      },
    },
  }
}

describe('dashboardWhitelabels', () => {
  it('converts each whitelabel\'s money into the platform currency and keeps counts', async () => {
    const answer = await getDashboardWhitelabels(range, now, deps(['bad']).deps)
    assert.equal(answer.currency, 'USD')
    const inr = answer.rows.find((r) => r.id === 'inr')!
    assert.equal(inr.currency, 'INR')
    assert.equal(inr.name, 'Rupee Club')
    close(inr.ngr, 120, 'ngr')
    close(inr.ggr, 240, 'ggr')
    close(inr.turnover, 1200, 'turnover')
    close(inr.ngrPrevious, 60, 'ngrPrevious')
    close(inr.pendingWithdrawalAmount, 360, 'pending amount')
    assert.equal(inr.activePlayers, 7)
    assert.equal(inr.pendingWithdrawals, 7)
    const usd = answer.rows.find((r) => r.id === 'usd')!
    assert.equal(usd.ngr, 100)
  })

  it('leaves a whitelabel that cannot be read out of the rows and names it', async () => {
    const answer = await getDashboardWhitelabels(range, now, deps(['bad']).deps)
    assert.deepEqual(answer.leftOut, ['Broken Club'])
    assert.ok(!answer.rows.some((r) => r.id === 'bad'))
  })

  it('sorts the rows by NGR, largest first', async () => {
    const answer = await getDashboardWhitelabels(range, now, deps(['bad']).deps)
    assert.deepEqual(answer.rows.map((r) => r.id), ['inr', 'usd'])
  })

  it('reads the period and the equal one before it; no range means today so far (IST)', async () => {
    const { deps: d, windows } = deps()
    await getDashboardWhitelabels(range, now, d)
    assert.deepEqual(windows[0], { tenant: 'usd', from: range.dateFrom, to: range.dateTo, previousFrom: '2026-11-30T18:30:00.001Z' })
    windows.length = 0
    await getDashboardWhitelabels({}, now, d)
    assert.equal(windows[0].from, '2026-12-15T18:30:00.000Z')
    assert.equal(windows[0].to, now.toISOString())
  })
})
