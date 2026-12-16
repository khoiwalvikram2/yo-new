import assert from 'node:assert/strict'
import { describe, test } from 'vitest'
import { agentDomainChoices, keepHiddenDomains, agentEditorValues, agentEditorSchema, agentRateInputs, createAgentInput, eligibleParentAgents, givesOpeningChips, tallyIsOn, updateAgentInput, type AgentEditorValues } from './agentEditorModel'
describe('agent editor contracts', () => {
  const valid = (): AgentEditorValues => ({ ...agentEditorValues(), username: 'agentone', password: 'fake-pass-1', allowedDomains: ['sports'], commissionRates: { sports: 10 } })
  test('every existing agent scheme may disable all domains; creation still requires a domain', () => {
    for (const schemeType of ['CREDIT', 'SHARING', 'COMMISSION'] as const) {
      const values = { ...valid(), schemeType, levelIndex: 1, allowedDomains: [] }
      assert.equal(agentEditorSchema(true).safeParse(values).success, true)
      assert.equal(agentEditorSchema(false).safeParse(values).success, false)
      assert.deepEqual(updateAgentInput('agent', values).allowedDomains, [])
    }
  })
  test('create retains normalization, creator parent enforcement and depth suggestion', () => {
    const values = valid(); values.username = ' AgentOne '; values.parentAgentId = 'other'; values.levelIndex = 1
    const input = createAgentInput(values, { id: 'creator', schemeType: 'COMMISSION', levelIndex: 2 })
    assert.equal(input.parentAgentId, 'creator'); assert.equal(input.levelIndex, 3); assert.equal(input.username, 'agentone')
    assert.equal(createAgentInput(values).parentAgentId, 'other')
  })
  test("a new agent's username follows the player's rule: small letters and digits only, no underscore, 3 to 50", () => {
    const message = (over: Partial<AgentEditorValues>) => agentEditorSchema(false).safeParse({ ...valid(), ...over }).error?.issues.find((issue) => issue.path[0] === 'username')?.message
    assert.equal(message({}), undefined); assert.equal(message({ username: 'agent7' }), undefined)
    assert.equal(message({ username: '' }), 'Username is required')
    assert.equal(message({ username: 'ab' }), 'Username must be at least 3 characters')
    assert.equal(message({ username: 'x'.repeat(51) }), 'Username must not exceed 50 characters')
    for (const username of ['agent_one', 'agent one', 'AgentOne', 'agent.one']) assert.equal(message({ username }), 'Username can only contain small letters and numbers', username)
    assert.equal(message({ _usernameError: 'This username is already taken' }), 'This username is already taken')
    // An existing agent's name is only shown on the edit page: one with an underscore does not block its save.
    assert.equal(agentEditorSchema(true).safeParse({ ...valid(), username: 'old_agent', password: '' }).success, true)
  })
  test('the password is checked as it is sent, without the spaces round it', () => {
    const message = (password: string) => agentEditorSchema(false).safeParse({ ...valid(), password }).error?.issues.find((issue) => issue.path[0] === 'password')?.message
    assert.equal(message('     a'), 'Password must be at least 6 characters')
    assert.equal(message('   '), 'Please enter password')
    assert.equal(message(' secret '), undefined)
  })
  test('the create input carries no phone and no status choice: a new agent is ACTIVE, in the base currency', () => {
    const input = createAgentInput({ ...valid(), currency: 'USD' })
    assert.deepEqual(input, { username: 'agentone', password: 'fake-pass-1', schemeType: 'COMMISSION', allowedDomains: ['sports'], status: 'ACTIVE', parentAgentId: null, levelIndex: null, tallyEnabled: false, tallyDomains: [], carryForwardLoss: false, currency: 'USD' })
    assert.equal('phone' in input, false)
    assert.equal('phone' in agentEditorValues(), false)
  })
  test('Carry Forward Loss: a new agent starts off; an admin sends it for COMMISSION only; an agent creator never sends it (owner 2026-12-14)', () => {
    const fresh = valid(); assert.equal(fresh.carryForwardLoss, false); assert.equal(createAgentInput(fresh).carryForwardLoss, false)
    fresh.carryForwardLoss = true
    assert.equal(createAgentInput(fresh).carryForwardLoss, true)
    assert.equal('carryForwardLoss' in createAgentInput(fresh, { id: 'creator', schemeType: 'COMMISSION', levelIndex: 1 }), false, 'only an administrator switches it')
    assert.equal(createAgentInput({ ...fresh, schemeType: 'SHARING', levelIndex: 1 }).carryForwardLoss, false, 'only COMMISSION carries')
  })
  test('Carry forward loss on edit: shows the stored switch; an admin sends it for COMMISSION; an agent caller never does', () => {
    const record = { id: 'edit', username: 'agentone', schemeType: 'COMMISSION', status: 'ACTIVE', levelIndex: 1 }
    assert.equal(agentEditorValues({ ...record, carryForwardLoss: true }).carryForwardLoss, true)
    assert.equal(agentEditorValues({ ...record, carryForwardLoss: false }).carryForwardLoss, false)
    assert.equal(agentEditorValues(record).carryForwardLoss, false)
    const values = agentEditorValues({ ...record, carryForwardLoss: true })
    assert.equal(updateAgentInput('edit', values).carryForwardLoss, true)
    assert.equal(updateAgentInput('edit', { ...values, carryForwardLoss: false }).carryForwardLoss, false)
    assert.equal('carryForwardLoss' in updateAgentInput('edit', values, { agentCaller: true }), false)
    assert.equal('carryForwardLoss' in updateAgentInput('edit', { ...values, schemeType: 'SHARING' }), false)
  })
  test('update does not introduce password/phone/username changes', () => {
    const input = updateAgentInput('edit', valid())
    assert.equal(input.id, 'edit'); assert.equal('password' in input, false); assert.equal('phone' in input, false); assert.equal('username' in input, false)
  })
  test('rates keep percentage conversion and send 0 (commission and sharing); blank and disallowed domains are not sent', () => {
    const values = valid(); values.allowedDomains = ['sports', 'casino', 'matka']; values.commissionRates = { sports: 10, casino: 0, matka: null, extra: 5 }
    assert.deepEqual(agentRateInputs('a', values, 'now'), [
      { agentId: 'a', domain: 'sports', commissionRate: 0.1, effectiveFrom: 'now' }, { agentId: 'a', domain: 'casino', commissionRate: 0, effectiveFrom: 'now' },
    ])
    values.allowedDomains = ['sports']
    values.schemeType = 'SHARING'; values.sharingRates = { sports: 0 }
    assert.deepEqual(agentRateInputs('a', values, 'now'), [{ agentId: 'a', domain: 'sports', shareRate: 0, effectiveFrom: 'now' }])
  })
  test('edit rate percentages round-trip without a second multiplication', () => {
    const values = agentEditorValues({ id: 'edit', username: 'agentone', schemeType: 'COMMISSION', status: 'ACTIVE', levelIndex: 1,
      allowedDomains: ['sports'], commissionRates: [{ domain: 'sports', rate: 10 }], sharingRates: [] })
    assert.equal(values.commissionRates.sports, 10)
    assert.equal(agentRateInputs('edit', values, 'now')[0].commissionRate, 0.1)
  })
  test('required credentials/domains/rates and parent caps remain enforced', () => {
    assert.equal(agentEditorSchema(false).safeParse(valid()).success, true)
    const values = valid(); values._caps.limits.sports = 5
    assert.equal(agentEditorSchema(false).safeParse(values).success, false)
    values._caps.limits.sports = 100; values._usernameError = 'Username unavailable'
    assert.equal(agentEditorSchema(false).safeParse(values).success, false)
    values._usernameError = ''; values._caps.blocked = true
    assert.equal(agentEditorSchema(false).safeParse(values).success, false)
    // A domain the whitelabel has no sharing for blocks the save.
    values._caps.blocked = false; values._caps.missingWhitelabelDomains = ['sports']
    assert.equal(agentEditorSchema(false).safeParse(values).success, false)
  })
  test('a rate above its cap is refused in words that name whose cap it is: the parent, or the whitelabel', () => {
    const message = (values: AgentEditorValues) => agentEditorSchema(false).safeParse(values).error?.issues.find((issue) => issue.path.join('.') === 'commissionRates.sports')?.message
    const values = valid(); values.commissionRates = { sports: 25 }
    assert.equal(message(values), undefined, 'no cap, nothing to exceed')
    values._caps.limits.sports = 20; values._caps.owner = 'parent'
    assert.equal(message(values), "Rate cannot exceed parent's rate (20.00%) for sports")
    values._caps.owner = 'whitelabel'
    assert.equal(message(values), "Rate cannot exceed the whitelabel's sharing (20.00%) for sports")
    values.commissionRates = { sports: 20 }; assert.equal(message(values), undefined, 'the cap itself is allowed')
    values.commissionRates = { sports: 150 }; assert.equal(message(values), 'Rate must be between 0 and 100')
    values.commissionRates = { sports: -1 }; assert.equal(message(values), 'Rate must be between 0 and 100')
    assert.equal(agentEditorValues()._caps.owner, null)
  })
  test('a new agent starts with the tally off; it is sent on for COMMISSION only, and only with a domain (AGE-09)', () => {
    // It started "on" with no domain: every screen showed Tally while commission was paid as off.
    const fresh = valid(); assert.equal(fresh.tallyEnabled, false); assert.equal(createAgentInput(fresh).tallyEnabled, false)
    fresh.tallyEnabled = true; fresh.tallyDomains = ['sports']
    assert.equal(createAgentInput(fresh).tallyEnabled, true); assert.deepEqual(createAgentInput(fresh).tallyDomains, ['sports'])
    fresh.tallyDomains = []
    assert.equal(createAgentInput(fresh).tallyEnabled, false, 'on with no domain is sent as off')
    fresh.schemeType = 'SHARING'; fresh.tallyEnabled = true; fresh.tallyDomains = ['sports']; fresh.levelIndex = 1
    assert.equal(createAgentInput(fresh).tallyEnabled, false); assert.deepEqual(createAgentInput(fresh).tallyDomains, [])
    const stored = agentEditorValues({ id: 'edit', username: 'agentone', schemeType: 'COMMISSION', status: 'ACTIVE', levelIndex: 1, tallyEnabled: false })
    assert.equal(stored.tallyEnabled, false); assert.equal(updateAgentInput('edit', stored).tallyEnabled, false)
  })
  test('an edit shows a stored tally as it is paid: on only with domains (AGE-09)', () => {
    const record = { id: 'edit', username: 'agentone', schemeType: 'COMMISSION', status: 'ACTIVE', levelIndex: 1, tallyEnabled: true }
    assert.equal(agentEditorValues({ ...record, tallyDomains: [] }).tallyEnabled, false, '12 live agents were stored on with no domain')
    assert.equal(agentEditorValues({ ...record, tallyDomains: null }).tallyEnabled, false)
    assert.equal(agentEditorValues({ ...record, tallyDomains: ['sports', 'casino'] }).tallyEnabled, true)
    assert.equal(tallyIsOn(true, ['matka']), true); assert.equal(tallyIsOn(true, []), false); assert.equal(tallyIsOn(false, ['matka']), false); assert.equal(tallyIsOn(undefined, null), false)
  })
  test('a COMMISSION tally switched on needs a domain; off needs none (AGE-09)', () => {
    const values = { ...valid(), levelIndex: 1, tallyEnabled: true, tallyDomains: [] as string[] }
    const parsed = agentEditorSchema(false).safeParse(values)
    assert.equal(parsed.success, false)
    assert.ok(!parsed.success && parsed.error.issues.some((issue) => issue.path.join('.') === 'tallyDomains' && /at least one domain/.test(issue.message)))
    assert.equal(agentEditorSchema(false).safeParse({ ...values, tallyDomains: ['sports'] }).success, true)
    assert.equal(agentEditorSchema(false).safeParse({ ...values, tallyEnabled: false }).success, true)
    assert.equal(agentEditorSchema(true).safeParse(values).success, false, 'an edit too')
  })
  test('an edit sends only the rates that changed (AGE-18): an unchanged one added another identical rate row', () => {
    const record = { id: 'edit', username: 'agentone', schemeType: 'COMMISSION', status: 'ACTIVE', levelIndex: 1, allowedDomains: ['sports', 'casino', 'matka'],
      commissionRates: [{ domain: 'sports', rate: 2 }, { domain: 'casino', rate: 3 }, { domain: 'matka', rate: 1.5 }], sharingRates: [] }
    const values = agentEditorValues(record)
    assert.deepEqual(agentRateInputs('edit', values, 'now', record), [], 'nothing changed, nothing sent')
    values.commissionRates.sports = 2.5
    assert.deepEqual(agentRateInputs('edit', values, 'now', record), [{ agentId: 'edit', domain: 'sports', commissionRate: 0.025, effectiveFrom: 'now' }])
    // A domain with no rate yet is sent; and without the record (creation) every rate is.
    const noMatka = { ...record, commissionRates: record.commissionRates.filter((row) => row.domain !== 'matka') }
    assert.deepEqual(agentRateInputs('edit', values, 'now', noMatka).map((input) => input.domain), ['sports', 'matka'])
    assert.equal(agentRateInputs('edit', values, 'now').length, 3)
    // SHARING compares against the sharing rates, to 2 decimals.
    const sharing = { ...record, schemeType: 'SHARING', commissionRates: [], sharingRates: [{ domain: 'sports', rate: 30.004 }] }
    const sharingValues = { ...agentEditorValues(sharing), allowedDomains: ['sports'] }
    assert.deepEqual(agentRateInputs('edit', sharingValues, 'now', sharing), [])
  })
  // Owner 2026-12-13: the CREDIT scheme has no credit reference, so the form holds none and the input sends none.
  test('a CREDIT agent is created with no credit reference (no creditLimit / creditReference)', () => {
    const values = valid(); values.schemeType = 'CREDIT'; values.levelIndex = 1; values.openingChips = 500
    assert.equal('creditLimit' in values, false, 'the form holds no credit reference')
    const input = createAgentInput(values)
    assert.equal('creditLimit' in input, false); assert.equal('creditReference' in input, false)
    assert.equal(input.openingChips, 500, 'opening chips stay')
  })
  test('opening chips are sent for CREDIT only when above 0, and cannot exceed the parent\'s free chips', () => {
    const values = valid(); values.schemeType = 'CREDIT'; values.levelIndex = 1; values.sharingRates = { sports: 5 }
    assert.equal('openingChips' in createAgentInput(values), false)
    values.openingChips = 0; assert.equal('openingChips' in createAgentInput(values), false)
    values.openingChips = 1500; assert.equal(createAgentInput(values).openingChips, 1500)
    values.schemeType = 'SHARING'; assert.equal('openingChips' in createAgentInput(values), false)
    values.schemeType = 'CREDIT'
    // The parent's free chips unknown: the server decides. Known: no more than they are.
    values._chipsFree = null; assert.equal(agentEditorSchema(false).safeParse(values).success, true)
    values._chipsFree = 1000
    const refused = agentEditorSchema(false).safeParse(values)
    assert.equal(refused.success, false)
    assert.equal(refused.error?.issues.find((issue) => issue.path[0] === 'openingChips')?.message, 'Not enough chips: 1000.00 free')
    values._chipsFree = 1500; assert.equal(agentEditorSchema(false).safeParse(values).success, true)
    values.openingChips = -5; assert.equal(agentEditorSchema(false).safeParse(values).success, false)
  })
  test('opening chips come only from the direct upline: an agent for its own sub-agent, an admin for a root agent', () => {
    const values = valid(); values.schemeType = 'CREDIT'; values.levelIndex = 1; values.sharingRates = { sports: 5 }; values.openingChips = 1500
    assert.equal(givesOpeningChips(values), true, 'an admin creating a root agent gives them from the whitelabel pool')
    assert.equal(createAgentInput(values).openingChips, 1500)
    values.parentAgentId = 'parent-1'; values.levelIndex = 3
    assert.equal(givesOpeningChips(values), false, 'under a parent an admin picked, that agent deposits them')
    assert.equal('openingChips' in createAgentInput(values), false, 'whatever the form still holds')
    assert.equal(createAgentInput(values).parentAgentId, 'parent-1')
    // An agent always creates its own direct sub-agent, so it gives them from its own chips.
    const creator = { id: 'agent-9', schemeType: 'CREDIT', levelIndex: 2 }
    assert.equal(givesOpeningChips(values, creator), true)
    const input = createAgentInput(values, creator)
    assert.equal(input.parentAgentId, 'agent-9'); assert.equal(input.openingChips, 1500)
    values.schemeType = 'SHARING'; assert.equal(givesOpeningChips(values, creator), false)
  })
  test('an agent editing a sub-agent sends domains and status only (no level, parent or tally)', () => {
    const values = agentEditorValues({ id: 'child', username: 'child', schemeType: 'COMMISSION', status: 'ACTIVE', levelIndex: 3, parentAgentId: 'p', tallyEnabled: true, allowedDomains: ['sports'] })
    assert.deepEqual(updateAgentInput('child', values, { agentCaller: true }), { id: 'child', allowedDomains: ['sports'], status: 'ACTIVE' })
    assert.deepEqual(Object.keys(updateAgentInput('child', values)).sort(), ['allowedDomains', 'carryForwardLoss', 'id', 'levelIndex', 'parentAgentId', 'status', 'tallyDomains', 'tallyEnabled'])
  })
  test('parent candidates share the scheme, are ACTIVE and (SHARING/CREDIT) sit above level 4', () => {
    const options = [
      { id: 'l1', username: 'l1', levelIndex: 1, schemeType: 'SHARING', status: 'ACTIVE' }, { id: 'l4', username: 'l4', levelIndex: 4, schemeType: 'SHARING', status: 'ACTIVE' },
      { id: 'sus', username: 'sus', levelIndex: 2, schemeType: 'SHARING', status: 'SUSPENDED' }, { id: 'com', username: 'com', levelIndex: 6, schemeType: 'COMMISSION', status: 'ACTIVE' },
    ]
    assert.deepEqual(eligibleParentAgents(options, 'SHARING').map((option) => option.id), ['l1'])
    assert.deepEqual(eligibleParentAgents(options, 'COMMISSION').map((option) => option.id), ['com'])
  })
})
describe('modules switched off for the whitelabel (owner 2026-12-10)', () => {
  const editing = (): AgentEditorValues => ({
    ...agentEditorValues({ id: 'a1', username: 'agentone', levelIndex: 1, schemeType: 'COMMISSION', status: 'ACTIVE', allowedDomains: ['sports', 'matka'],
      commissionRates: [{ domain: 'sports', rate: 5 }, { domain: 'matka', rate: 3 }] }),
  })
  test('the domain choices leave the off products out; a pick keeps the hidden ones the agent already has', () => {
    assert.deepEqual(agentDomainChoices(['sports', 'casino', 'matka'], ['matka']), ['sports', 'casino'])
    assert.deepEqual(keepHiddenDomains(['casino'], ['sports', 'matka'], ['matka']), ['casino', 'matka'])
    assert.deepEqual(keepHiddenDomains([], ['matka'], ['matka']), ['matka'])
    assert.deepEqual(keepHiddenDomains(['sports'], ['sports', 'matka'], []), ['sports'])
  })
  test('a hidden product with no rate does not block the save, and its rate is never sent', () => {
    const values = { ...editing(), commissionRates: { sports: 5 } }
    assert.equal(agentEditorSchema(true, ['matka']).safeParse(values).success, true)
    assert.equal(agentEditorSchema(true, []).safeParse(values).success, false)
    const changed = { ...editing(), commissionRates: { sports: 6, matka: 9 } }
    assert.deepEqual(agentRateInputs('a1', changed, '2026-12-10', undefined, ['matka']).map((row) => row.domain), ['sports'])
    // The update still sends the hidden product back as the agent has it.
    assert.deepEqual(updateAgentInput('a1', editing()).allowedDomains, ['sports', 'matka'])
  })
})
