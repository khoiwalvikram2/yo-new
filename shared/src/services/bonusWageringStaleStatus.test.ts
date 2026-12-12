/**
 * updateBonusWagering reads the player's active cards, then writes each card's wagering back. A card can stop being
 * active in between (the 15-minute expiry job, a forfeit or a switch). The write must then change nothing: it must
 * not put an expired or cancelled card back to active or completed, and must not release its bonus to cash.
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

/** The card is read as active; the write finds it `stillActive` or not. */
function setup(stillActive: boolean) {
  let reads = 0
  return sqlFake([
    {
      match: has('select', 'from "bonus_awards"', 'inner join "bonus_campaigns"', '"current_wagering"', '"rules_json"'),
      rows: () => (reads++ === 0 ? [ACTIVE_CARD] : []),
    },
    {
      match: has('update "bonus_awards"', 'returning'),
      rows: () => (stillActive ? [{ id: ACTIVE_CARD.id }] : []),
    },
  ])
}

const releaseRan = (flat: string[]) =>
  flat.some((s) => s.includes('"wallets"') || (s.startsWith('select') && s.includes('"completed_at"')))

describe('updateBonusWagering and a card that stopped being active', () => {
  test('the write is guarded on the card still being active', async () => {
    const { tx, statements } = setup(false)
    await updateBonusWagering(7, 'wl', 20, 'sports', undefined, 'bonus', tx)
    const write = statements.find((s) => s.flat.startsWith('update "bonus_awards"'))
    assert.ok(write, 'no wagering write')
    assert.ok(write!.flat.includes('"status" = $'), `the write is not guarded on status: ${write!.flat}`)
    assert.ok(write!.params.includes('active'), 'the write does not require status active')
  })

  test('an expired card gets no release to cash', async () => {
    const { tx, statements } = setup(false)
    await updateBonusWagering(7, 'wl', 20, 'sports', undefined, 'bonus', tx)
    assert.equal(releaseRan(statements.map((s) => s.flat)), false, 'the bonus was released for a card that is no longer active')
  })

  test('a card still active completes and is released as before', async () => {
    const { tx, statements } = setup(true)
    await updateBonusWagering(7, 'wl', 20, 'sports', undefined, 'bonus', tx)
    assert.equal(releaseRan(statements.map((s) => s.flat)), true, 'the completed roll_over bonus was not released')
  })
})
