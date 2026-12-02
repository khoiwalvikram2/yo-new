/**
 * A player's username as the admin and agent create forms take it (owner, 2026-11-18): small letters and
 * digits only, no spaces, 3 to 50 characters, unique in the tenant. The form cleans the input as it is typed;
 * these are the same rules on the server, so a caller that skips the form cannot store anything else.
 *
 * And the controls a new player starts with: its upline's. The upline of a player with an agent is that agent
 * (its allowedDomains); of a player with none, the whitelabel (the games it has switched on).
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  PLAYER_USERNAME_MAX,
  PLAYER_USERNAME_MIN,
  generatePlayerUsername,
  normalizePlayerUsername,
  playerUsernameProblem,
} from '../playerUsername.js'
import {
  bettingFlagsFromAgentDomains,
  bettingFlagsFromWhitelabelGames,
  newPlayerDomainFlags,
} from '../../players/resolvers/agentPlayerCreation.js'

describe('normalizePlayerUsername', () => {
  it('trims and lower-cases, and turns anything that is not a string into an empty name', () => {
    assert.equal(normalizePlayerUsername('  Rahul99 '), 'rahul99')
    assert.equal(normalizePlayerUsername('ABC'), 'abc')
    assert.equal(normalizePlayerUsername(undefined), '')
    assert.equal(normalizePlayerUsername(null), '')
    assert.equal(normalizePlayerUsername(42), '')
  })
})

describe('playerUsernameProblem', () => {
  it('accepts small letters and digits between the two lengths', () => {
    for (const name of ['abc', 'rahul99', '123', 'a1b2c3', 'x'.repeat(PLAYER_USERNAME_MAX)]) {
      assert.equal(playerUsernameProblem(name), null, name)
    }
  })

  it('refuses a space, an underscore, a dot, a capital or any other character', () => {
    for (const name of ['rahul kumar', 'rahul_99', 'rahul.99', 'Rahul', 'rahul-99', 'rahul@99', 'राहुल', 'rahul\t9']) {
      assert.equal(playerUsernameProblem(name), 'Username can only contain small letters and numbers', name)
    }
  })

  it('refuses a name that is too short or too long, and says which', () => {
    assert.equal(playerUsernameProblem(''), 'Username is required')
    assert.equal(playerUsernameProblem('ab'), `Username must be at least ${PLAYER_USERNAME_MIN} characters`)
    assert.equal(
      playerUsernameProblem('x'.repeat(PLAYER_USERNAME_MAX + 1)),
      `Username must not exceed ${PLAYER_USERNAME_MAX} characters`,
    )
  })
})

describe('generatePlayerUsername', () => {
  it('makes a name that passes its own rules', () => {
    for (let i = 0; i < 50; i += 1) {
      const name = generatePlayerUsername()
      assert.equal(name.length, 12)
      assert.equal(playerUsernameProblem(name), null, name)
    }
  })
})

describe('the controls a new player starts with', () => {
  const ALL_ON = { sportsVisible: true, sportsBetAllowed: true, casinoVisible: true, casinoBetAllowed: true, matkaVisible: true, matkaBetAllowed: true }

  it('a whitelabel gives its players every game it has switched on', () => {
    assert.deepEqual(bettingFlagsFromWhitelabelGames({ sportsEnabled: true, casinoEnabled: true, matkaEnabled: true }), ALL_ON)
    assert.deepEqual(bettingFlagsFromWhitelabelGames({ sportsEnabled: true, casinoEnabled: false, matkaEnabled: true }), {
      ...ALL_ON, casinoVisible: false, casinoBetAllowed: false,
    })
  })

  it('a game the whitelabel never set is on, as the app config itself defaults it', () => {
    assert.deepEqual(bettingFlagsFromWhitelabelGames({}), ALL_ON)
    assert.deepEqual(bettingFlagsFromWhitelabelGames(null), ALL_ON)
    assert.deepEqual(bettingFlagsFromWhitelabelGames(undefined), ALL_ON)
  })

  it('with nothing asked for, the player gets exactly the upline\'s controls, matka included', () => {
    const matkaAgent = bettingFlagsFromAgentDomains(['sports', 'matka'])
    assert.deepEqual(newPlayerDomainFlags({}, matkaAgent), matkaAgent)
    assert.deepEqual(newPlayerDomainFlags({}, ALL_ON), ALL_ON)
  })

  it('a control switched off in the input stays off; one switched on cannot exceed the upline', () => {
    const sportsOnly = bettingFlagsFromAgentDomains(['sports'])
    assert.deepEqual(newPlayerDomainFlags({ casinoVisible: true, casinoBetAllowed: true, matkaVisible: true, matkaBetAllowed: true }, sportsOnly), sportsOnly)
    assert.deepEqual(newPlayerDomainFlags({ sportsBetAllowed: false }, ALL_ON), { ...ALL_ON, sportsBetAllowed: false })
  })

  it('a null in the input is "not asked for", not "off"', () => {
    assert.deepEqual(newPlayerDomainFlags({ sportsVisible: null, matkaBetAllowed: null }, ALL_ON), ALL_ON)
  })
})
