/**
 * A Matka bet is placed on an active bonus card but settles later. If the card stopped being active in between
 * (expired by the 15-minute job, forfeited or cancelled), settlement must not count the stake towards it: counting it
 * could complete an expired card and release bonus money to cash. A rollback (reverse) still reconciles as before.
 *
 * No database: a drizzle pg-proxy (sqlFake) answers the reads and records every statement.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { has, sqlFake } from '../services/__tests__/sqlFake.js'
import { updateMatkaBonusWagering } from './bonus.js'

function card(status: string) {
  return {
    id: 51,
    campaign_id: 3,
    user_id: 7,
    domain: 'matka',
    type: 'deposit',
    amount: '100',
    currency: 'INR',
    wagering_req: '100',
    current_wagering: '90',
    status,
    rules_json: {},
    distribution_type: 'roll_over',
    tenant: 'wl',
  }
}

function setup(status: string) {
  return sqlFake([
    { match: has('select', 'from "bonus_awards"', 'for update'), rows: [card(status)] },
    { match: has('select', '"completed_at"', 'from "bonus_awards"'), rows: [] },
  ])
}

const wageringWrites = (flat: string[]) => flat.filter((s) => s.startsWith('update "bonus_awards"'))

describe('updateMatkaBonusWagering and a card that is no longer active', () => {
  for (const status of ['expired', 'cancelled']) {
    test(`a settled bet adds no wagering to a ${status} card`, async () => {
      const { tx, statements } = setup(status)
      await updateMatkaBonusWagering(tx, { tenant: 'wl', userId: 7, awardId: 51, stake: 2000n })
      const writes = wageringWrites(statements.map((s) => s.flat))
      assert.equal(writes.length, 0, `the ${status} card was written: ${writes.join(' | ')}`)
    })
  }

  test('an active card still completes', async () => {
    const { tx, statements } = setup('active')
    await updateMatkaBonusWagering(tx, { tenant: 'wl', userId: 7, awardId: 51, stake: 2000n })
    const [write] = statements.filter((s) => s.flat.startsWith('update "bonus_awards"'))
    assert.ok(write, 'no wagering write for an active card')
    assert.ok(write.params.includes('completed'), 'the active card did not complete')
  })

  test('a rollback on an expired card still reconciles its wagering', async () => {
    const { tx, statements } = setup('expired')
    await updateMatkaBonusWagering(tx, { tenant: 'wl', userId: 7, awardId: 51, stake: 2000n, reverse: true })
    assert.equal(wageringWrites(statements.map((s) => s.flat)).length, 1, 'the rollback did not write the wagering back')
  })
})
