// One bonus card per deposit (owner 2026-12-12): the Bonus History table has one row per deposit that gave bonus cards,
// and the player takes one card per deposit. src/components/bonus/depositGroups.ts is the pure grouping behind it.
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

test('the wording counts bonuses in plain English', () => {
  assert.equal(groups.otherBonusesPhrase(1), 'the other bonus');
  assert.equal(groups.otherBonusesPhrase(2), 'the other 2 bonuses');
  assert.equal(groups.depositChoiceNote(1), 'Choose one bonus for this deposit.');
  assert.equal(groups.depositChoiceNote(2), 'Choose one bonus for this deposit. The other bonus will be forfeited.');
  assert.equal(groups.depositChoiceNote(3), 'Choose one bonus for this deposit. The other 2 bonuses will be forfeited.');
  assert.equal(groups.siblingsForfeitSentence(2), 'The other 2 bonuses from this deposit will be forfeited.');
  assert.equal(groups.siblingsForfeitSentence(1, true), 'The other bonus from this deposit will also be forfeited.');
});

// Until the user-backend knows depositRef and activatedAt it rejects a query that names them; the page asks again
// without the fields the server named. graphqlRequest throws the first GraphQL message on HTTP 200; a validation
// failure comes back as HTTP 400, which axios throws with every GraphQL error in the response body.
test('the fields a GraphQL error says are unknown are found, from a thrown Error or an HTTP 400 body', () => {
  const unknown = field => `Cannot query field "${field}" on type "BonusAward".`;
  const fields = ['depositRef', 'activatedAt'];
  assert.deepEqual(plain(groups.missingQueryFields(new Error(unknown('depositRef')), fields)), ['depositRef']);
  assert.deepEqual(plain(groups.missingQueryFields(new Error(unknown('activatedAt')), fields)), ['activatedAt']);
  const http400 = messages => ({ isAxiosError: true, message: 'Request failed with status code 400', response: { status: 400, data: { data: null, errors: messages.map(message => ({ message })) } } });
  assert.deepEqual(plain(groups.missingQueryFields(http400([unknown('depositRef'), unknown('activatedAt')]), fields)), ['depositRef', 'activatedAt']);
  assert.deepEqual(plain(groups.missingQueryFields(http400([unknown('activatedAt')]), fields)), ['activatedAt']);
  assert.deepEqual(plain(groups.missingQueryFields(new Error(unknown('activatedAt')), ['depositRef'])), [], 'only the fields asked about');
  for (const other of [new Error('Unauthorized'), new Error('Request failed with status code 500'), http400([unknown('foo')]), new Error(unknown('activatedAtX')), null, undefined, 'depositRef'])
    assert.deepEqual(plain(groups.missingQueryFields(other, fields)), [], String(other?.message ?? other));
});
