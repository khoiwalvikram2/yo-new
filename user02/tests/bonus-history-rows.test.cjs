// Bonus History (client spec, owner 2026-12-12): /bonus is one table with a row per deposit (the cards that share a
// depositRef) and a row per card no deposit created. src/components/bonus/bonusHistoryRows.ts is the pure part:
// rows, their order, amounts, statuses and IDs, and which card can still be activated.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./load-source.cjs');

const rows = loader()('src/components/bonus/bonusHistoryRows.ts');
// node:vm objects come from another realm; compare plain copies.
const plain = value => JSON.parse(JSON.stringify(value));
const NOW = Date.parse('2026-12-12T12:00:00.000Z');
const PAST = '2026-12-10T00:00:00.000Z';
const FUTURE = '2026-12-20T00:00:00.000Z';
const card = (id, extra = {}) => ({
  id, amount: 100, status: 'pending', depositRef: null, depositAmount: null, currency: 'INR', type: 'deposit',
  awardedAt: '2026-12-01T10:00:00.000Z', createdAt: '2026-12-01T10:00:00.000Z', activatedAt: null, expiresAt: null, ...extra,
});
const build = cards => rows.buildBonusHistoryRows(cards, NOW);
const summary = list => plain(list.map(row => [row.key, row.typeLabel, row.depositAmount, row.bonusAmount, row.status, row.id]));

test('one row per deposit and one per card from no deposit, newest first, dated by the earliest award', () => {
  const list = build([
    card('11', { depositRef: 'dr:123', depositAmount: 1000, awardedAt: '2026-12-01T10:00:02.000Z' }),
    card('12', { depositRef: 'dr:123', depositAmount: 1000, awardedAt: '2026-12-01T10:00:00.000Z' }),
    card('20', { type: 'signup', awardedAt: '2026-12-03T09:00:00.000Z' }),
    card('30', { depositRef: 'wlp:45', depositAmount: 500, awardedAt: '2026-12-05T10:00:00.000Z' }),
    card('40', { type: 'referral_deposit', depositAmount: 800, awardedAt: null, createdAt: '2026-11-20T00:00:00.000Z' }),
    card('52', { depositRef: 'legacy:51', depositAmount: 2000, awardedAt: '2026-11-10T00:00:00.000Z' }),
    card('51', { depositRef: 'legacy:51', depositAmount: 2000, awardedAt: '2026-11-10T00:00:00.000Z' }),
    card('60', { type: 'mystery_type', awardedAt: null, createdAt: null }),
  ]);
  assert.deepEqual(summary(list), [
    ['deposit:wlp:45', 'Deposit', 500, null, 'available', '45'],
    ['card:20', 'Sign Up', null, 100, 'available', '20'],
    ['deposit:dr:123', 'Deposit', 1000, null, 'available', '123'],
    ['card:40', 'Referral', 800, 100, 'available', '40'],
    ['deposit:legacy:51', 'Deposit', 2000, null, 'available', '51'],
    ['card:60', 'mystery_type', null, 100, 'available', '60'],
  ]);
  assert.equal(list[2].date, '2026-12-01T10:00:00.000Z');
  assert.deepEqual(plain(list[2].cards.map(item => item.id)), ['11', '12']);
  assert.equal(list[5].date, null, 'a card with no usable date goes last');
  assert.deepEqual(plain(build([])), []);
});

test('a card from no deposit keeps its own row even when its type is deposit (a backend without depositRef)', () => {
  const list = build([card('1', { depositAmount: 1000 }), card('2', { depositAmount: 1000, depositRef: '  ' })]);
  assert.deepEqual(summary(list), [['card:1', 'Deposit', 1000, 100, 'available', '1'], ['card:2', 'Deposit', 1000, 100, 'available', '2']]);
});

test('a deposit row shows no bonus amount until a card is activated, then that card\'s amount', () => {
  const list = build([
    card('a1', { depositRef: 'dr:1', amount: 100 }), card('a2', { depositRef: 'dr:1', amount: 200 }),
    card('b1', { depositRef: 'dr:2', amount: 250, status: 'active', activatedAt: '2026-12-02T00:00:00.000Z' }), card('b2', { depositRef: 'dr:2', amount: 400, status: 'cancelled' }),
    // A backend without activatedAt: an active or completed card is the one taken.
    card('c1', { depositRef: 'dr:3', amount: 300, status: 'completed', activatedAt: undefined }), card('c2', { depositRef: 'dr:3', amount: 500, status: 'cancelled', activatedAt: undefined }),
  ]);
  const byRef = Object.fromEntries(list.map(row => [row.depositRef, row]));
  assert.equal(byRef['dr:1'].bonusAmount, null); assert.equal(byRef['dr:1'].chosen, null); assert.equal(byRef['dr:1'].taken, false);
  assert.equal(byRef['dr:2'].bonusAmount, 250); assert.equal(byRef['dr:2'].chosen.id, 'b1'); assert.equal(byRef['dr:2'].taken, true);
  assert.equal(byRef['dr:3'].bonusAmount, 300); assert.equal(byRef['dr:3'].chosen.id, 'c1');
});

test('a deposit row\'s status comes from its cards: active, awarded, expired, available, forfeited', () => {
  const at = '2026-12-02T00:00:00.000Z';
  const cases = [
    ['active', [card('1', { status: 'active', activatedAt: at }), card('2', { status: 'cancelled' })], 'active', 100],
    ['completed', [card('1', { status: 'completed', activatedAt: at }), card('2', { status: 'cancelled' })], 'awarded', 100],
    ['activated then expired', [card('1', { status: 'expired', activatedAt: at, amount: 70 }), card('2', { status: 'cancelled' })], 'expired', 70],
    ['activated then forfeited', [card('1', { status: 'cancelled', activatedAt: at, amount: 80 }), card('2', { status: 'cancelled' })], 'forfeited', 80],
    ['one still open', [card('1', { expiresAt: PAST }), card('2', { expiresAt: FUTURE })], 'available', null],
    ['every pending card past its expiry', [card('1', { expiresAt: PAST }), card('2', { expiresAt: PAST })], 'expired', null],
    ['expired by the server', [card('1', { status: 'expired' }), card('2', { status: 'expired' })], 'expired', null],
    ['nothing left', [card('1', { status: 'cancelled' }), card('2', { status: 'cancelled' })], 'forfeited', null],
    // A legacy group: one card was taken before the one-per-deposit rule; the others cannot be taken now.
    ['legacy, one taken', [card('1', { status: 'completed' }), card('2'), card('3')], 'awarded', 100],
  ];
  for (const [name, cards, status, amount] of cases) {
    const [row] = build(cards.map(item => ({ ...item, depositRef: 'dr:9' })));
    assert.equal(row.status, status, name); assert.equal(row.bonusAmount, amount, name);
  }
});

test('a card from no deposit shows its own amount and status', () => {
  const cases = [['pending', {}, 'available'], ['active', { status: 'active' }, 'active'], ['completed', { status: 'completed' }, 'awarded'], ['claimed', { status: 'claimed' }, 'awarded'],
    ['expired', { status: 'expired' }, 'expired'], ['past expiry', { expiresAt: PAST }, 'expired'], ['cancelled', { status: 'cancelled' }, 'forfeited']];
  for (const [name, extra, status] of cases) {
    const [row] = build([card('s', { type: 'signup', amount: 75, ...extra })]);
    assert.equal(row.status, status, name); assert.equal(row.bonusAmount, 75, name);
  }
  assert.equal(rows.bonusStatusLabels.available, 'Available'); assert.equal(rows.bonusStatusLabels.awarded, 'Awarded');
  assert.equal(rows.bonusStatusLabels.forfeited, 'Forfeited'); assert.equal(rows.bonusStatusLabels.expired, 'Expired'); assert.equal(rows.bonusStatusLabels.active, 'Active');
});

test('only a pending, unexpired card of a deposit with nothing taken can be activated; its open siblings are counted', () => {
  const [open] = build([card('1', { depositRef: 'dr:1' }), card('2', { depositRef: 'dr:1' }), card('3', { depositRef: 'dr:1', expiresAt: PAST }), card('4', { depositRef: 'dr:1', expiresAt: FUTURE })]);
  assert.deepEqual(plain(open.cards.map(item => rows.cardStatus(open, item, NOW))), ['available', 'available', 'expired', 'available']);
  assert.deepEqual(plain(open.cards.map(item => rows.canActivateCard(open, item, NOW))), [true, true, false, true]);
  assert.equal(rows.openSiblingCount(open, open.cards[0], NOW), 2, 'the expired card is not counted');
  const [taken] = build([card('1', { depositRef: 'dr:2', status: 'active' }), card('2', { depositRef: 'dr:2' })]);
  assert.deepEqual(plain(taken.cards.map(item => rows.cardStatus(taken, item, NOW))), ['active', 'forfeited']);
  assert.deepEqual(plain(taken.cards.map(item => rows.canActivateCard(taken, item, NOW))), [false, false]);
  const [single] = build([card('9', { type: 'signup' })]);
  assert.equal(rows.canActivateCard(single, single.cards[0], NOW), true); assert.equal(rows.openSiblingCount(single, single.cards[0], NOW), 0);
});

test('a deposit\'s ID is the number in its depositRef; a legacy group shows a card id', () => {
  assert.equal(rows.depositIdFromRef('dr:123'), '123');
  assert.equal(rows.depositIdFromRef('wlp:45'), '45');
  assert.equal(rows.depositIdFromRef(' adj: 9 '), '9');
  assert.equal(rows.depositIdFromRef('weird'), 'weird');
  for (const ref of ['legacy:678', '', '  ', null, undefined, 'dr:']) assert.equal(rows.depositIdFromRef(ref), null, String(ref));
  const [legacyTaken] = build([card('700', { depositRef: 'legacy:678' }), card('678', { depositRef: 'legacy:678' }), card('701', { depositRef: 'legacy:678', status: 'completed' })]);
  assert.equal(legacyTaken.id, '701', 'the card taken');
  const [legacyOpen] = build([card('700', { depositRef: 'legacy:678' }), card('678', { depositRef: 'legacy:678' })]);
  assert.equal(legacyOpen.id, '678', 'else the first card');
  const [odd] = build([card('5', { depositRef: 'dr:' })]);
  assert.equal(odd.id, '5', 'a ref with no number shows the card id');
});

// Owner 2026-12-12: a Roll Over card is wagered in the bonus wallet (as before) or in the main wallet. A user-backend
// without wageringWallet, or a null one, means the bonus wallet.
test('a card\'s wagering wallet is main only when the server says so; only a Roll Over card is wagered from it', () => {
  assert.equal(rows.wageringWalletOf('main'), 'main');
  assert.equal(rows.wageringWalletOf(' MAIN '), 'main');
  for (const value of ['bonus', null, undefined, '', 'other', 1]) assert.equal(rows.wageringWalletOf(value), 'bonus', String(value));
  assert.equal(rows.isRollOver('roll_over'), true);
  for (const value of ['instant_cash', 'instant_otp', null, undefined]) assert.equal(rows.isRollOver(value), false, String(value));
  assert.equal(rows.isMainWalletCard({ distributionType: 'roll_over', wageringWallet: 'main' }), true);
  for (const [name, item] of [
    ['bonus wallet', { distributionType: 'roll_over', wageringWallet: 'bonus' }],
    ['null wallet', { distributionType: 'roll_over', wageringWallet: null }],
    ['no wallet field', { distributionType: 'roll_over' }],
    ['instant cash', { distributionType: 'instant_cash', wageringWallet: 'main' }],
    ['no distribution type', { wageringWallet: 'main' }],
  ]) assert.equal(rows.isMainWalletCard(item), false, name);
});

test('type labels name the known bonus types', () => {
  assert.equal(rows.bonusTypeLabel('signup'), 'Sign Up');
  assert.equal(rows.bonusTypeLabel('referral_deposit'), 'Referral');
  assert.equal(rows.bonusTypeLabel('direct_amount'), 'Direct Amount');
  assert.equal(rows.bonusTypeLabel('new_kind'), 'new_kind');
  assert.equal(rows.bonusTypeLabel(null), 'Bonus');
});

test('a forfeited card\'s time: its own completedAt when cancelled, else when its deposit\'s other card was taken', () => {
  const [row] = build([
    card('1', { depositRef: 'dr:7', status: 'active', activatedAt: '2026-12-02T10:00:00.000Z' }),
    card('2', { depositRef: 'dr:7', status: 'cancelled', completedAt: '2026-12-02T10:00:01.000Z' }),
    // A legacy group: still pending, though its deposit's other card was taken.
    card('3', { depositRef: 'dr:7' }),
    card('4', { depositRef: 'dr:7', status: 'cancelled', completedAt: null }),
  ]);
  const at = id => rows.cardForfeitedAt(row, row.cards.find(c => c.id === id), NOW);
  assert.equal(at('1'), null, 'the card taken was not forfeited');
  assert.equal(at('2'), '2026-12-02T10:00:01.000Z');
  assert.equal(at('3'), '2026-12-02T10:00:00.000Z', 'when its deposit\'s other card was activated');
  assert.equal(at('4'), null, 'no time is known');
  const [open] = build([card('9')]);
  assert.equal(rows.cardForfeitedAt(open, open.cards[0], NOW), null, 'an open card has no forfeit time');
  const [expired] = build([card('8', { status: 'expired', completedAt: '2026-12-05T00:00:00.000Z' })]);
  assert.equal(rows.cardForfeitedAt(expired, expired.cards[0], NOW), null, 'an expired card was not forfeited');
});
