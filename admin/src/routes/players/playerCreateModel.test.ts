import assert from 'node:assert/strict'
import { describe, test } from 'vitest'
import { PLAYER_TYPES, playerTypeOptions, USERNAME_MAX, adminPlayerInput, agentPlayerInput, cleanUsername, givesOpeningChips, needsPhone, playerCreateSchema, playerCreateValues, phoneAvailabilityValue, usernameProblem } from './playerCreateModel'
const filled = { name: 'Alice', username: 'alice99', phone: '9876543210', password: 'fake-pass-1' }
describe('player create contracts', () => {
  test('the username box keeps small letters and digits only: capitals become small, a space or anything else is dropped', () => {
    assert.equal(cleanUsername('Rahul Kumar_99'), 'rahulkumar99')
    assert.equal(cleanUsername('  A.B-C@d\t1  '), 'abcd1')
    assert.equal(cleanUsername('राहुल9'), '9')
    assert.equal(cleanUsername(' '), '')
    assert.equal(cleanUsername('x'.repeat(USERNAME_MAX + 5)).length, USERNAME_MAX)
  })
  test('a username is required in both forms, 3 to 50 small letters and digits, and not one the server already holds', () => {
    assert.equal(usernameProblem('rahul99'), null); assert.equal(usernameProblem('123'), null)
    assert.equal(usernameProblem(''), 'Username is required')
    assert.equal(usernameProblem('ab'), 'Username must be at least 3 characters')
    assert.equal(usernameProblem('x'.repeat(USERNAME_MAX + 1)), 'Username must not exceed 50 characters')
    for (const name of ['rahul kumar', 'rahul_99', 'Rahul', 'rahul.99']) assert.equal(usernameProblem(name), 'Username can only contain small letters and numbers', name)
    for (const agentMode of [false, true]) {
      const value = { ...playerCreateValues(null, agentMode ? 'SHARING' : undefined), ...filled }
      const message = (over: Partial<typeof value>) => playerCreateSchema(agentMode).safeParse({ ...value, ...over }).error?.issues.find((issue) => issue.path[0] === 'username')?.message
      assert.equal(message({}), undefined)
      assert.equal(message({ username: '' }), 'Username is required')
      assert.equal(message({ username: 'ab' }), 'Username must be at least 3 characters')
      assert.equal(message({ username: 'Player_A' }), 'Username can only contain small letters and numbers')
      assert.equal(message({ _usernameError: 'This username is already taken' }), 'This username is already taken')
    }
  })
  test("a CREDIT agent's player has no phone: not asked for, not checked, not sent; every other type needs one", () => {
    assert.equal(needsPhone('AGENT_CREDIT'), false)
    for (const type of ['REGULAR', 'WHITELABEL_CREDIT', 'SHARING_AGENT_PLAYER', 'COMMISSION_AGENT_PLAYER']) assert.equal(needsPhone(type), true, type)
    // Admin form. A number left over from another type, even a refused one, does not get in the way.
    const admin = { ...playerCreateValues('default'), ...filled, playerType: 'AGENT_CREDIT', agentId: 'credit-1' }
    for (const over of [{ phone: '' }, { phone: '12' }, { _phoneError: 'Phone already registered' }]) {
      assert.equal(playerCreateSchema(false).safeParse({ ...admin, ...over }).success, true, JSON.stringify(over))
      assert.equal(adminPlayerInput({ ...admin, ...over }).phone, undefined, JSON.stringify(over))
    }
    for (const playerType of ['REGULAR', 'WHITELABEL_CREDIT']) {
      const refused = playerCreateSchema(false).safeParse({ ...admin, playerType, agentId: '', phone: '' })
      assert.equal(refused.error?.issues.find((issue) => issue.path[0] === 'phone')?.message, 'Please enter phone number', playerType)
    }
    // An agent's form: CREDIT asks for none, SHARING and COMMISSION still do.
    const credit = { ...playerCreateValues(null, 'CREDIT'), ...filled, phone: '' }
    assert.equal(playerCreateSchema(true).safeParse(credit).success, true)
    assert.equal(agentPlayerInput(credit, { id: 'a', schemeType: 'CREDIT' }).phone, undefined)
    assert.equal(agentPlayerInput({ ...credit, phone: '9876543210' }, { id: 'a', schemeType: 'CREDIT' }).phone, undefined)
    for (const scheme of ['SHARING', 'COMMISSION']) {
      const value = { ...playerCreateValues(null, scheme), ...filled }
      assert.equal(playerCreateSchema(true).safeParse({ ...value, phone: '' }).error?.issues.find((issue) => issue.path[0] === 'phone')?.message, 'Phone number is required', scheme)
      assert.equal(agentPlayerInput(value, { id: 'a', schemeType: scheme }).phone, '9876543210', scheme)
    }
  })
  test('the admin input carries only what the form asks for; the server settles controls, limits, status, currency and bonus', () => {
    const value = { ...playerCreateValues('default'), ...filled, name: ' Alice ', password: ' fake-pass-1 ' }
    assert.equal(playerCreateSchema(false).safeParse(value).success, true)
    assert.deepEqual(JSON.parse(JSON.stringify(adminPlayerInput(value))), { name: 'Alice', username: 'alice99', phone: '+919876543210', password: 'fake-pass-1', playerType: 'REGULAR' })
    assert.deepEqual(JSON.parse(JSON.stringify(adminPlayerInput({ ...value, vipTier: 'silver' }))).vipTierId, 'silver')
    assert.equal(phoneAvailabilityValue('9876543210', '91'), '+919876543210')
    assert.equal(phoneAvailabilityValue('919876543210', '91'), '919876543210')
  })
  test('admin credit players carry their agent and credit reference, and never a VIP tier', () => {
    const value = { ...playerCreateValues(), ...filled, playerType: 'AGENT_CREDIT', agentId: 'credit-1', vipTier: 'silver' }
    const input = adminPlayerInput(value)
    assert.equal(input.agentId, 'credit-1'); assert.equal(input.creditLimit, 0); assert.equal(input.vipTierId, undefined)
    // A credit limit entered by the admin is sent; a regular player never carries one.
    assert.equal(adminPlayerInput({ ...value, creditLimit: 750 }).creditLimit, 750)
    assert.equal(adminPlayerInput({ ...value, playerType: 'WHITELABEL_CREDIT', agentId: '', creditLimit: 300 }).creditLimit, 300)
    assert.equal(adminPlayerInput({ ...value, playerType: 'REGULAR', creditLimit: 750 }).creditLimit, undefined)
    assert.equal(adminPlayerInput({ ...value, playerType: 'REGULAR' }).agentId, undefined)
    assert.equal(playerCreateSchema(false).safeParse({ ...value, creditLimit: -5 }).success, false)
    // An agent's player needs its agent.
    assert.equal(playerCreateSchema(false).safeParse({ ...value, agentId: '' }).error?.issues.find((issue) => issue.path[0] === 'agentId')?.message, 'Please select an agent')
  })
  test('the agent input carries no type, currency, bonus or limit: the server derives them from the owning agent', () => {
    const value = { ...playerCreateValues(null, 'CREDIT'), ...filled }
    assert.equal(playerCreateSchema(true).safeParse(value).success, true)
    assert.deepEqual(JSON.parse(JSON.stringify(agentPlayerInput(value, { id: 'a', schemeType: 'CREDIT' }))), { username: 'alice99', password: 'fake-pass-1', name: 'Alice', agentId: 'a', creditLimit: 0 })
    assert.deepEqual(JSON.parse(JSON.stringify(agentPlayerInput(value, { id: 'a', schemeType: 'COMMISSION' }))), { username: 'alice99', password: 'fake-pass-1', name: 'Alice', phone: '9876543210', agentId: 'a' })
  })
  test('credit players carry a credit reference and opening chips; opening chips are sent only above 0', () => {
    const admin = { ...playerCreateValues(), ...filled, playerType: 'WHITELABEL_CREDIT', creditLimit: 1000, openingChips: 400 }
    const input = adminPlayerInput(admin)
    assert.equal(input.creditLimit, 1000); assert.equal(input.openingChips, 400)
    assert.equal('openingChips' in adminPlayerInput({ ...admin, openingChips: 0 }), false)
    assert.equal('openingChips' in adminPlayerInput({ ...admin, playerType: 'REGULAR' }), false)
    // An agent credit player under its chosen CREDIT agent gets both, its chips from that agent (owner decision 2026-11-04).
    const agentCredit = adminPlayerInput({ ...admin, playerType: 'AGENT_CREDIT', agentId: 'credit-1' })
    assert.equal(agentCredit.agentId, 'credit-1'); assert.equal(agentCredit.creditLimit, 1000); assert.equal(agentCredit.openingChips, 400)
    // A sharing or commission agent's player is no credit player: neither is sent.
    const sharing = adminPlayerInput({ ...admin, playerType: 'SHARING_AGENT_PLAYER', agentId: 'sharing-1' })
    assert.equal(sharing.creditLimit, undefined); assert.equal('openingChips' in sharing, false)
    // A CREDIT agent gives them to its own player; a sub-agent's player starts at zero.
    const agentValue = { ...playerCreateValues(null, 'CREDIT'), ...filled, creditLimit: 2000, openingChips: 500 }
    const own = agentPlayerInput(agentValue, { id: 'a', schemeType: 'CREDIT' })
    assert.equal(own.creditLimit, 2000); assert.equal(own.openingChips, 500)
    const forSub = agentPlayerInput({ ...agentValue, targetAgentId: 'sub-1' }, { id: 'a', schemeType: 'CREDIT' })
    assert.equal(forSub.agentId, 'sub-1'); assert.equal(forSub.creditLimit, 0); assert.equal('openingChips' in forSub, false)
    assert.equal('openingChips' in agentPlayerInput(agentValue, { id: 'a', schemeType: 'SHARING' }), false)
  })
  test('opening chips cannot exceed the parent\'s free chips when they are known', () => {
    const value = { ...playerCreateValues(), ...filled, playerType: 'WHITELABEL_CREDIT', openingChips: 600, _chipsFree: null as number | null }
    assert.equal(playerCreateSchema(false).safeParse(value).success, true)
    value._chipsFree = 500
    const refused = playerCreateSchema(false).safeParse(value)
    assert.equal(refused.success, false)
    assert.equal(refused.error?.issues.find((issue) => issue.path[0] === 'openingChips')?.message, 'Not enough chips: 500.00 free')
    assert.equal(playerCreateSchema(false).safeParse({ ...value, openingChips: 500 }).success, true)
    assert.equal(playerCreateSchema(false).safeParse({ ...value, openingChips: -1 }).success, false)
    // An agent's player for a sub-agent gets no opening chips, so the check does not apply.
    const agentValue = { ...playerCreateValues(null, 'CREDIT'), ...filled, openingChips: 600, _chipsFree: 500 }
    assert.equal(playerCreateSchema(true).safeParse(agentValue).success, false)
    assert.equal(playerCreateSchema(true).safeParse({ ...agentValue, targetAgentId: 'sub-1' }).success, true)
    // An agent credit player an admin creates: limited by its chosen agent's free chips (owner decision 2026-11-04).
    const agentCredit = { ...value, playerType: 'AGENT_CREDIT', agentId: 'credit-1' }
    assert.equal(playerCreateSchema(false).safeParse({ ...agentCredit, openingChips: 600 }).error?.issues.find((issue) => issue.path[0] === 'openingChips')?.message, 'Not enough chips: 500.00 free')
    assert.equal(playerCreateSchema(false).safeParse({ ...agentCredit, openingChips: 500 }).success, true)
    assert.equal(playerCreateSchema(false).safeParse({ ...agentCredit, openingChips: 600, _chipsFree: null }).success, true, 'unknown: the server checks it')
  })
  test('opening chips come only from the direct parent: the pool or the chosen CREDIT agent for an admin, an agent for its own player', () => {
    const admin = playerCreateValues()
    assert.equal(givesOpeningChips({ ...admin, playerType: 'WHITELABEL_CREDIT' }, false), true)
    // An agent credit player's fields wait for its agent: that agent's chips fund them.
    assert.equal(givesOpeningChips({ ...admin, playerType: 'AGENT_CREDIT' }, false), false)
    assert.equal(givesOpeningChips({ ...admin, playerType: 'AGENT_CREDIT', agentId: 'credit-1' }, false), true)
    assert.equal(givesOpeningChips({ ...admin, playerType: 'SHARING_AGENT_PLAYER', agentId: 'sharing-1' }, false), false)
    assert.equal(givesOpeningChips({ ...admin, playerType: 'COMMISSION_AGENT_PLAYER', agentId: 'commission-1' }, false), false)
    assert.equal(givesOpeningChips({ ...admin, playerType: 'REGULAR' }, false), false)
    const agent = playerCreateValues(null, 'CREDIT')
    assert.equal(givesOpeningChips(agent, true), true)
    assert.equal(givesOpeningChips({ ...agent, targetAgentId: 'sub-1' }, true), false)
    assert.equal(givesOpeningChips(playerCreateValues(null, 'SHARING'), true), false)
  })
  test('phone/password requirements and unavailable phone remain enforced', () => {
    const value = { ...playerCreateValues(), ...filled, password: 'short' }
    assert.equal(playerCreateSchema(false).safeParse(value).success, false)
    value.password = 'fake-pass-1'; value._phoneError = 'Already registered'
    assert.equal(playerCreateSchema(false).safeParse(value).error?.issues.find((issue) => issue.path[0] === 'phone')?.message, 'Already registered')
    // One rule in both forms, the server's: a password is required and has at least 8 characters, spaces not counted.
    const message = (agentMode: boolean, password: string) => playerCreateSchema(agentMode).safeParse({ ...value, _phoneError: '', password }).error?.issues.find((issue) => issue.path[0] === 'password')?.message
    assert.equal(message(false, ''), 'Password is required'); assert.equal(message(false, '   '), 'Password is required')
    assert.equal(message(false, 'seven77'), 'Password must be at least 8 characters'); assert.equal(message(true, '123456'), 'Password must be at least 8 characters')
    assert.equal(message(false, 'fake-pass-1'), undefined); assert.equal(message(true, 'fake-pass-1'), undefined)
  })
})

test('agents switched off for the whitelabel (owner 2026-12-10): no agent player type to pick', () => {
  assert.deepEqual(playerTypeOptions([]).map((t) => t.value), PLAYER_TYPES.map((t) => t.value))
  assert.deepEqual(playerTypeOptions(['agents']).map((t) => t.value), ['REGULAR', 'WHITELABEL_CREDIT'])
})
