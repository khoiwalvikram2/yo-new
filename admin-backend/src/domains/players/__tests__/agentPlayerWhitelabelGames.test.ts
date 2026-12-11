/**
 * A player created under an agent gets the agent's games, and never one its whitelabel has switched off
 * (owner, 2026-12-10). Before, only a player with no agent was limited by the whitelabel's switches. No database.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { bettingFlagsFromAgentDomains, withinWhitelabelGames } from '../resolvers/agentPlayerCreation.js'

describe('withinWhitelabelGames', () => {
  it('takes away a game the whitelabel has switched off, visible and bettable together', () => {
    const flags = withinWhitelabelGames(bettingFlagsFromAgentDomains(['sports', 'casino', 'matka']), { casinoEnabled: false })
    assert.deepEqual(flags, {
      sportsVisible: true, sportsBetAllowed: true,
      casinoVisible: false, casinoBetAllowed: false,
      matkaVisible: true, matkaBetAllowed: true,
    })
  })

  it('never adds a game the agent does not have', () => {
    const flags = withinWhitelabelGames(bettingFlagsFromAgentDomains(['matka']), { sportsEnabled: true, casinoEnabled: true, matkaEnabled: true })
    assert.equal(flags.sportsVisible, false)
    assert.equal(flags.casinoBetAllowed, false)
    assert.equal(flags.matkaBetAllowed, true)
  })

  it('treats a switch never set as on', () => {
    const agentFlags = bettingFlagsFromAgentDomains(['sports', 'casino'])
    assert.deepEqual(withinWhitelabelGames(agentFlags, null), agentFlags)
    assert.deepEqual(withinWhitelabelGames(agentFlags, { sportsEnabled: null }), agentFlags)
  })
})
