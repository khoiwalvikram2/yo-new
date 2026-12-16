/**
 * The dashboard's chip helpers after the credit reference went (owner 2026-12-13, migration 0028): the credit
 * shape, the "low on chips" ranking and the Ref P/L sums are gone; the chip-chain readers stay (their figures are
 * covered by dashboardChips.integration.test.ts).
 *
 * Run: node --env-file-if-exists=.env --test --import tsx src/services/__tests__/dashboardChipFigures.test.ts
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import * as figures from '../dashboardChipFigures.js'

describe('dashboardChipFigures without a credit reference', () => {
  it('no longer exports the credit shape, the low-on-chips ranking or the Ref P/L sums', () => {
    for (const gone of ['creditShapeOf', 'creditAgentsByChipUse', 'sumRefPnl', 'splitRefPnl']) {
      assert.equal(gone in figures, false, gone)
    }
  })

  it('keeps the chip-chain readers', () => {
    for (const kept of ['agentChipAccounts', 'playerChipAccounts', 'topCreditAgents', 'whitelabelCreditPlayers'] as const) {
      assert.equal(typeof figures[kept], 'function', kept)
    }
  })
})
