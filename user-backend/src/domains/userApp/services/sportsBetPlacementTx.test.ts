/**
 * Unit tests for sports placement helpers (no DB).
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { computeSportsPlacementLiability, lockActiveEventsInTx } from './sportsBetPlacementTx.js'

test('computeSportsPlacementLiability exchange back = stake', () => {
  assert.equal(computeSportsPlacementLiability('exchange', 'back', 100, 2.0, null), 100)
})

test('computeSportsPlacementLiability exchange lay = (odds-1)*stake', () => {
  assert.equal(computeSportsPlacementLiability('exchange', 'lay', 100, 3.0, null), 200)
})

test('computeSportsPlacementLiability fancy back with oddsSize uses stake liability', () => {
  assert.equal(computeSportsPlacementLiability('fancy', 'back', 50, 10, 100), 50)
})

test('computeSportsPlacementLiability fancy lay uses stake * oddsSize/100', () => {
  assert.equal(computeSportsPlacementLiability('fancy', 'lay', 100, 5, 80), 80)
})

/** A transaction stand-in that answers the event lock read with `rows` and records how it was asked. */
function eventLockTx(rows: Array<{ id: string; status: string }>) {
  const calls: { lock?: string; selects: number } = { selects: 0 }
  const tx = {
    select: () => {
      calls.selects++
      const chain = {
        from: () => chain,
        where: () => chain,
        for: async (mode: string) => { calls.lock = mode; return rows },
      }
      return chain
    },
  }
  return { tx, calls }
}

test('lockActiveEventsInTx locks each bet event FOR SHARE, so the event auto-close waits for the bet', async () => {
  const { tx, calls } = eventLockTx([{ id: 'e1', status: 'active' }, { id: 'e2', status: 'active' }])
  await lockActiveEventsInTx(tx, ['e1', 'e2', 'e1'])
  assert.equal(calls.lock, 'share')
  assert.equal(calls.selects, 1)
})

test('lockActiveEventsInTx refuses a bet on an event closed meanwhile, or one that is gone', async () => {
  await assert.rejects(lockActiveEventsInTx(eventLockTx([{ id: 'e1', status: 'inactive' }]).tx, ['e1']), /Event is not active/)
  await assert.rejects(lockActiveEventsInTx(eventLockTx([]).tx, ['e1']), /Event is not active/)
})

test('lockActiveEventsInTx asks nothing for no events', async () => {
  const { tx, calls } = eventLockTx([])
  await lockActiveEventsInTx(tx, [])
  assert.equal(calls.selects, 0)
})
