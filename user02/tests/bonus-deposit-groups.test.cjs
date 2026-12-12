// One bonus card per deposit (owner 2026-12-12): the Available tab lists the deposits that gave bonus cards, and the
// player takes one card per deposit. src/components/bonus/depositGroups.ts is the pure grouping behind that list.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./load-source.cjs');

const groups = loader()('src/components/bonus/depositGroups.ts');
// node:vm objects come from another realm; compare plain copies.
const plain = value => JSON.parse(JSON.stringify(value));
const card = (id, extra = {}) => ({ id, depositRef: null, depositAmount: null, currency: 'INR', awardedAt: null, createdAt: '2026-12-01T00:00:00.000Z', ...extra });

test('cards with the same depositRef form one deposit group; cards without one stay as other bonuses', () => {
  const bonuses = [
    card('a1', { depositRef: 'dr:1', depositAmount: 1000, awardedAt: '2026-12-02T10:00:00.000Z' }),
    card('signup', { depositRef: null }),
    card('a2', { depositRef: 'dr:1', depositAmount: 1000, awardedAt: '2026-12-02T10:00:05.000Z' }),
    card('code', {}),
    card('b1', { depositRef: 'wlp:45', depositAmount: 500, awardedAt: '2026-12-05T08:00:00.000Z' }),
  ];
  delete bonuses[3].depositRef; // a backend without the field sends no key at all
  const { deposits, others } = groups.groupBonusesByDeposit(bonuses);
  assert.deepEqual(plain(deposits.map(group => [group.ref, group.bonuses.map(bonus => bonus.id)])), [['wlp:45', ['b1']], ['dr:1', ['a1', 'a2']]]);
  assert.deepEqual(plain(others.map(bonus => bonus.id)), ['signup', 'code']);
});

test('a deposit group carries the deposit amount in its card\'s currency and the earliest awarded (else created) date', () => {
  const { deposits } = groups.groupBonusesByDeposit([
    card('late', { depositRef: 'dr:7', depositAmount: null, awardedAt: '2026-12-03T12:00:00.000Z' }),
    card('early', { depositRef: 'dr:7', depositAmount: 2500, currency: 'USD', awardedAt: null, createdAt: '2026-12-03T09:30:00.000Z' }),
  ]);
  assert.equal(deposits.length, 1);
  assert.equal(deposits[0].depositAmount, 2500);
  assert.equal(deposits[0].currency, 'USD');
  assert.equal(deposits[0].date, '2026-12-03T09:30:00.000Z');
});

test('deposits are listed newest first; a deposit without a usable date goes last, ties keep their order', () => {
  const { deposits } = groups.groupBonusesByDeposit([
    card('undated', { depositRef: 'adj:9', awardedAt: null, createdAt: null }),
    card('old', { depositRef: 'legacy:678', awardedAt: '2026-11-01T00:00:00.000Z' }),
    card('new', { depositRef: 'dr:200', awardedAt: '2026-12-10T00:00:00.000Z' }),
    card('same-a', { depositRef: 'dr:150', awardedAt: '2026-12-05T00:00:00.000Z' }),
    card('same-b', { depositRef: 'dr:151', awardedAt: '2026-12-05T00:00:00.000Z' }),
    card('bad-date', { depositRef: 'dr:3', awardedAt: 'not a date', createdAt: null }),
  ]);
  assert.deepEqual(plain(deposits.map(group => group.ref)), ['dr:200', 'dr:150', 'dr:151', 'legacy:678', 'adj:9', 'dr:3']);
  assert.equal(deposits.find(group => group.ref === 'adj:9').date, null);
});

test('a blank depositRef is no deposit; nothing at all gives no groups', () => {
  assert.deepEqual(plain(groups.groupBonusesByDeposit([])), { deposits: [], others: [] });
  const { deposits, others } = groups.groupBonusesByDeposit([card('blank', { depositRef: '  ' }), card('empty', { depositRef: '' })]);
  assert.equal(deposits.length, 0);
  assert.deepEqual(plain(others.map(bonus => bonus.id)), ['blank', 'empty']);
});

test('siblings are the other cards of the same deposit; a card with no deposit has none', () => {
  const bonuses = [card('a1', { depositRef: 'dr:1' }), card('a2', { depositRef: 'dr:1' }), card('a3', { depositRef: 'dr:1' }), card('b1', { depositRef: 'dr:2' }), card('x', {}), card('y', {})];
  assert.deepEqual(plain(groups.depositSiblings(bonuses, bonuses[1]).map(bonus => bonus.id)), ['a1', 'a3']);
  assert.deepEqual(plain(groups.depositSiblings(bonuses, bonuses[3])), []);
  assert.deepEqual(plain(groups.depositSiblings(bonuses, bonuses[4])), [], 'two cards without a deposit are not siblings');
});

// A group the migration made ('legacy:...') can hold a card already taken (active or completed) next to pending
// ones; the server refuses those pending cards, so the page shows them disabled (shared/src/services/bonusDepositCards.ts).
test('a deposit is taken when one of its cards is active or completed; other statuses and cards without a deposit are not', () => {
  const taken = groups.takenDepositRefs([
    card('done', { depositRef: 'legacy:678', status: 'completed' }), card('left', { depositRef: 'legacy:678', status: 'available' }),
    card('running', { depositRef: 'legacy:9', status: 'active' }),
    card('claimed', { depositRef: 'dr:5', status: 'claimed' }), card('gone', { depositRef: 'dr:6', status: 'forfeited' }),
    card('old', { depositRef: 'dr:7', status: 'expired' }), card('open', { depositRef: 'dr:8', status: 'available' }),
    card('signup', { depositRef: null, status: 'active' }),
  ]);
  assert.deepEqual([...taken].sort(), ['legacy:678', 'legacy:9']);
});

test('the wording counts bonuses in plain English', () => {
  assert.equal(groups.bonusOptionsLabel(1), '1 bonus option');
  assert.equal(groups.bonusOptionsLabel(3), '3 bonus options');
  assert.equal(groups.otherBonusesPhrase(1), 'the other bonus');
  assert.equal(groups.otherBonusesPhrase(2), 'the other 2 bonuses');
  assert.equal(groups.depositChoiceNote(1), 'Choose one bonus for this deposit.');
  assert.equal(groups.depositChoiceNote(2), 'Choose one bonus for this deposit. The other bonus will be forfeited.');
  assert.equal(groups.depositChoiceNote(3), 'Choose one bonus for this deposit. The other 2 bonuses will be forfeited.');
  assert.equal(groups.siblingsForfeitSentence(2), 'The other 2 bonuses from this deposit will be forfeited.');
  assert.equal(groups.siblingsForfeitSentence(1, true), 'The other bonus from this deposit will also be forfeited.');
});

test('a GraphQL error about the missing depositRef field is recognised, from a thrown Error or an HTTP 400 body', () => {
  const message = 'Cannot query field "depositRef" on type "BonusAward".';
  assert.equal(groups.isMissingDepositRefField(new Error(message)), true);
  assert.equal(groups.isMissingDepositRefField({ isAxiosError: true, message: 'Request failed with status code 400', response: { status: 400, data: { data: null, errors: [{ message }] } } }), true);
  for (const other of [new Error('Unauthorized'), new Error('Request failed with status code 500'), { response: { data: { errors: [{ message: 'Cannot query field "foo" on type "BonusAward".' }] } } }, null, undefined, 'depositRef'])
    assert.equal(groups.isMissingDepositRefField(other), false, String(other?.message ?? other));
});
