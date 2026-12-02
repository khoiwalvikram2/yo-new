/**
 * An agent's username (owner, 2026-11-18): a NEW agent's follows the player's rule, small letters and digits
 * only, no spaces, no underscore, 3 to 50 characters, stored in small letters. The create form cleans the input
 * as it is typed; this is the same rule on the server.
 *
 * Agents created before it keep the names they have, and many carry an underscore. The rule for an account that
 * already exists (setAgentCredentials) is therefore the old one: tightening it would refuse an admin re-keying
 * such an agent under its own name.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { validateAgentUsername, validateNewAgentUsername } from '../agentUsernameValidation.js'

describe('validateNewAgentUsername', () => {
  it('accepts small letters and digits, and stores what was typed trimmed and in small letters', () => {
    assert.deepEqual(validateNewAgentUsername('agentjohn7'), { valid: true, normalized: 'agentjohn7' })
    assert.deepEqual(validateNewAgentUsername('  AgentJohn7 '), { valid: true, normalized: 'agentjohn7' })
    assert.deepEqual(validateNewAgentUsername('123'), { valid: true, normalized: '123' })
    assert.equal(validateNewAgentUsername('x'.repeat(50)).valid, true)
  })

  it('refuses an underscore, a space, a dot or any other character, in the words the form shows', () => {
    for (const name of ['agent_john', 'agent john', 'agent.john', 'agent-john', 'agent@john', 'एजेंट1']) {
      assert.deepEqual(validateNewAgentUsername(name), { valid: false, message: 'Username can only contain small letters and numbers' }, name)
    }
  })

  it('refuses a missing, too short or too long name, and says which', () => {
    for (const none of ['', '   ', undefined, null, 42]) {
      assert.deepEqual(validateNewAgentUsername(none), { valid: false, message: 'Username is required' }, JSON.stringify(none))
    }
    assert.deepEqual(validateNewAgentUsername('ab'), { valid: false, message: 'Username must be at least 3 characters' })
    assert.deepEqual(validateNewAgentUsername('x'.repeat(51)), { valid: false, message: 'Username must not exceed 50 characters' })
  })
})

describe('validateAgentUsername (an account that already exists)', () => {
  it('still accepts the underscore that older agents carry', () => {
    assert.deepEqual(validateAgentUsername('agent_john'), { valid: true, normalized: 'agent_john' })
    assert.equal(validateAgentUsername('Agent_John').valid, false)
    assert.equal(validateAgentUsername('agent john').valid, false)
  })
})
