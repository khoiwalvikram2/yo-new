/**
 * updateBonusWagering reads the player's active cards, then writes each card's wagering. A card can stop being active
 * in between (the 15-minute expiry job, a forfeit or a switch). The write must then change nothing: it must not put an
 * expired or cancelled card back to active or completed, and must not release its bonus to cash.
 *
 * Since 0027 the card is locked (FOR UPDATE, status 'active') after the player's wallet row and before anything is
 * written, and the increment itself is still guarded on status 'active' (bonusWageringContributions.test.ts covers the
 * increment's shape).
 *
 * No database: a drizzle pg-proxy (sqlFake) answers the reads and records every statement.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { has, sqlFake } from './__tests__/sqlFake.js'
import { updateBonusWagering } from './bonusService.js'

const ACTIVE_CARD = {
  id: 41,
  campaign_id: 3,
  user_id: 7,
  domain: 'global',
  type: 'deposit',
  amount: '100',
  currency: 'INR',
  wagering_req: '100',
  current_wagering: '90',
  status: 'active',
  rules_json: {},
  distribution_type: 'roll_over',
}

/** The card is read as active; under its lock it is `stillActive` or not. */
function setup(stillActive: boolean) {
  return sqlFake([
    {
      match: has('select', 'from "bonus_awards"', 'inner join "bonus_campaigns"', '"current_wagering"', '"rules_json"'),
      rows: [ACTIVE_CARD],
    },
    { match: has('select', 'from "wallets"', 'for update'), rows: [{ id: 900 }] },
    { match: (s) => s.flat.startsWith('select') && s.flat.includes('from "bonus_awards"') && s.flat.includes('for update'), rows: stillActive ? [{ id: 41 }] : [] },
    { match: has('insert into "bonus_wagering_contributions"'), rows: [{ id: 1 }] },
    {
      match: has('update "bonus_awards"', 'returning'),
      rows: () => (stillActive ? [{ id: ACTIVE_CARD.id, current_wagering: '110', wagering_req: '100', status: 'completed' }] : []),
    },
  ])
}

const releaseRan = (flat: string[]) =>
  flat.some((s) => s.includes('"wallets"') && !s.includes('for update') || (s.startsWith('select') && s.includes('"completed_at"')))

describe('updateBonusWagering and a card that stopped being active', () => {
  test('the card is locked as still active before anything is written; the write itself is guarded too', async () => {
    const { db, statements } = setup(true)
    await updateBonusWagering(7, 'wl', 20, 'sports', undefined, 'bonus', db, { betRef: 'sports:s1' })
    const lock = statements.findIndex((s) => s.flat.startsWith('select') && s.flat.includes('from "bonus_awards"') && s.flat.includes('for update'))
    assert.ok(lock >= 0, 'the card is not locked')
    assert.ok(statements[lock].params.includes('active'), 'the lock does not require status active')
    const write = statements.find((s) => s.flat.startsWith('update "bonus_awards"'))
    assert.ok(write, 'no wagering write')
    assert.ok(statements.indexOf(write!) > lock, 'the card is written before it is locked')
    assert.ok(write!.flat.includes('"status" = $'), `the write is not guarded on status: ${write!.flat}`)
    assert.ok(write!.params.includes('active'), 'the write does not require status active')
  })

  test('an expired card gets no wagering, no contribution and no release to cash', async () => {
    const { db, statements } = setup(false)
    await updateBonusWagering(7, 'wl', 20, 'sports', undefined, 'bonus', db, { betRef: 'sports:s1' })
    const flat = statements.map((s) => s.flat)
    assert.equal(flat.filter((s) => s.startsWith('update "bonus_awards"')).length, 0)
    assert.equal(flat.filter((s) => s.startsWith('insert into "bonus_wagering_contributions"')).length, 0)
    assert.equal(releaseRan(flat), false, 'the bonus was released for a card that is no longer active')
  })

  test('a card still active completes and is released as before', async () => {
    const { db, statements } = setup(true)
    await updateBonusWagering(7, 'wl', 20, 'sports', undefined, 'bonus', db, { betRef: 'sports:s1' })
    assert.equal(releaseRan(statements.map((s) => s.flat)), true, 'the completed roll_over bonus was not released')
  })
})
