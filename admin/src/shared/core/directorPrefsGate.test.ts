/**
 * A Super Admin's requests carry the mode and whitelabel saved for them in the database. On a page load the
 * store starts at core mode and learns the saved choice a moment later; requests sent before that read All
 * whitelabels (zero pending withdrawals, zero players) and nothing asked them again until a poll, or never.
 */
import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test, vi } from 'vitest'
import { DIRECTOR_PREFS_WAIT_MS, resetDirectorPrefsGate, settleDirectorPrefs, waitForDirectorPrefs } from './directorPrefsGate'

beforeEach(() => {
  resetDirectorPrefsGate()
  vi.useFakeTimers()
})
afterEach(() => { vi.useRealTimers() })

/** Whether the promise has resolved, read after the timers advance. */
function track(p: Promise<void>): () => boolean {
  let done = false
  void p.then(() => { done = true })
  return () => done
}

describe("the wait for a Super Admin's saved mode", () => {
  test('a request waits until the saved mode is known', async () => {
    const done = track(waitForDirectorPrefs())
    await vi.advanceTimersByTimeAsync(1000)
    assert.equal(done(), false)
    settleDirectorPrefs()
    await vi.advanceTimersByTimeAsync(0)
    assert.equal(done(), true)
  })

  test('once it is known, a request goes at once', async () => {
    settleDirectorPrefs()
    const done = track(waitForDirectorPrefs())
    await vi.advanceTimersByTimeAsync(0)
    assert.equal(done(), true)
  })

  test('a request waits at most the limit, and the ones after it do not wait', async () => {
    const first = track(waitForDirectorPrefs())
    await vi.advanceTimersByTimeAsync(DIRECTOR_PREFS_WAIT_MS - 1)
    assert.equal(first(), false)
    await vi.advanceTimersByTimeAsync(1)
    assert.equal(first(), true)
    const second = track(waitForDirectorPrefs())
    await vi.advanceTimersByTimeAsync(0)
    assert.equal(second(), true)
  })

  test('settling says whether requests already went with other values', async () => {
    assert.equal(settleDirectorPrefs(), false, 'the first answer: every request waited for it')
    assert.equal(settleDirectorPrefs(), true, 'a later answer: requests went with the first one')
    resetDirectorPrefsGate()
    void waitForDirectorPrefs()
    await vi.advanceTimersByTimeAsync(DIRECTOR_PREFS_WAIT_MS)
    assert.equal(settleDirectorPrefs(), true, 'the wait ran out: requests went with the default')
  })

  test('a sign-out closes it again for the next sign-in', async () => {
    settleDirectorPrefs()
    resetDirectorPrefsGate()
    const done = track(waitForDirectorPrefs())
    await vi.advanceTimersByTimeAsync(100)
    assert.equal(done(), false)
  })
})
