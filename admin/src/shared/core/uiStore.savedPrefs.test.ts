/**
 * applySavedDirectorPrefs: the mode and whitelabel the database holds for a Super Admin reach the store, open the
 * wait in directorPrefsGate, and ask the queries again only when some already went with other values.
 */
import assert from 'node:assert/strict'
import { beforeEach, describe, test, vi } from 'vitest'

const client = vi.hoisted(() => ({ mutate: vi.fn(), query: vi.fn(), clearStore: vi.fn(), resetStore: vi.fn(() => Promise.resolve()) }))
vi.mock('@/shared/core/api', () => ({ apolloClient: client }))

import { applySavedDirectorPrefs, useUIStore } from './uiStore'
import { resetDirectorPrefsGate, settleDirectorPrefs, waitForDirectorPrefs } from './directorPrefsGate'

beforeEach(() => {
  client.resetStore.mockClear()
  resetDirectorPrefsGate()
  useUIStore.setState({ directorMode: 'core', selectedWhitelabelId: null })
})

describe('the saved mode applied on a page load', () => {
  test('reaches the store and lets the waiting requests go, without asking anything again', async () => {
    let released = false
    void waitForDirectorPrefs().then(() => { released = true })
    applySavedDirectorPrefs({ directorMode: 'whitelabel', selectedWhitelabelId: 'demo-club' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(useUIStore.getState().directorMode, 'whitelabel')
    assert.equal(useUIStore.getState().selectedWhitelabelId, 'demo-club')
    assert.equal(released, true)
    assert.equal(client.resetStore.mock.calls.length, 0)
  })

  test('asks the queries again when some already went with other values', () => {
    settleDirectorPrefs()
    applySavedDirectorPrefs({ directorMode: 'whitelabel', selectedWhitelabelId: 'demo-club' })
    assert.equal(client.resetStore.mock.calls.length, 1)
  })

  test('a value the database did not give (its query failed) reaches the store but does not let requests go', async () => {
    let released = false
    void waitForDirectorPrefs().then(() => { released = true })
    applySavedDirectorPrefs({ directorMode: 'core', selectedWhitelabelId: null, fromDatabase: false })
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(released, false)
    applySavedDirectorPrefs({ directorMode: 'whitelabel', selectedWhitelabelId: 'demo-club', fromDatabase: true })
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(released, true)
    assert.equal(client.resetStore.mock.calls.length, 0)
  })

  test('asks nothing again when the saved values are the ones already in use', () => {
    settleDirectorPrefs()
    applySavedDirectorPrefs({ directorMode: 'core', selectedWhitelabelId: null })
    assert.equal(client.resetStore.mock.calls.length, 0)
  })
})
