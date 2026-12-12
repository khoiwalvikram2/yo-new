// One bonus card per deposit (owner 2026-12-12) on /bonus: the Available tab lists the deposits that gave bonus cards;
// a deposit opens only its own cards and the player activates one. With an active bonus, the player is first asked to
// forfeit it. Cards from no deposit (and every card while the backend has no depositRef yet) stay plain cards.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
for (const name of ['window', 'document', 'navigator', 'HTMLElement', 'Event', 'CustomEvent', 'localStorage']) {
  Object.defineProperty(globalThis, name, { configurable: true, value: name === 'window' ? dom.window : dom.window[name] });
}
// Lifecycle only; native dialog focus handling is browser-tested.
dom.window.HTMLDialogElement.prototype.showModal = function() { this.open = true; };
dom.window.HTMLDialogElement.prototype.close = function() { this.open = false; };
const React = require('react');
const { MemoryRouter } = require('react-router-dom');
const { cleanup, fireEvent, render, waitFor, within } = require('@testing-library/react');
const { loader } = require('./load-source.cjs');

const MISSING_FIELD = 'Cannot query field "depositRef" on type "UserBonus".';
const raw = (id, extra = {}) => ({
  id, bonusAmount: 100, createdAt: '2026-12-01T10:00:00.000Z', awardedAt: '2026-12-01T10:00:00.000Z', completedAt: null, claimedAt: null,
  depositAmount: null, expiresAt: null, wageringAmount: 0, fulfilledAmount: 0, status: 'pending', firstDepositRequired: false, firstDepositMade: true,
  currency: 'INR', distributionType: 'roll_over', domain: 'casino', type: 'deposit',
  campaignDetails: { id: `campaign-${id}`, name: `Bonus ${id}`, type: 'deposit', domain: 'casino', status: 'active', currency: 'INR' },
  depositRef: null, ...extra,
});
const depositA = extra => ({ depositRef: 'dr:1', depositAmount: 1000, awardedAt: '2026-12-01T10:00:00.000Z', ...extra });
const depositB = extra => ({ depositRef: 'wlp:2', depositAmount: 500, awardedAt: '2026-12-05T10:00:00.000Z', ...extra });
const fixtures = () => [
  raw('a1', depositA()), raw('a2', depositA()), raw('signup', { type: 'signup' }), raw('a3', depositA()), raw('b1', depositB()),
];

function harness(options = {}) {
  const state = { bonuses: options.bonuses || fixtures() };
  const calls = { queries: [], activations: [], switches: [], success: [], errors: [] };
  const graphqlRequest = async (query, variables) => {
    if (/activateBonus/.test(query)) {
      calls.activations.push(variables);
      (options.onActivate || (() => {}))(state, variables.bonusId);
      return { activateBonus: { meta: { code: 200 }, data: [{ id: variables.bonusId, status: 'active' }] } };
    }
    calls.queries.push(query);
    if (options.failQuery) { const failure = options.failQuery(query); if (failure) throw failure; }
    const data = state.bonuses.map(bonus => {
      if (!options.withoutField) return bonus;
      const { depositRef, ...rest } = bonus; return rest;
    });
    return { bonusData: { meta: { code: 200 }, data } };
  };
  const auth = { isAuthenticated: true, openAuthModal() {}, user: { id: 'player-1', playerType: 'REGULAR' }, syncWallet: async () => {} };
  const load = loader({
    '@/lib/auth': { useAuth: () => auth },
    '@/lib/graphqlClient': { graphqlRequest },
    '@/lib/request': { requestWithToast: fn => fn() },
    '@/lib/notify': { notify: { success: message => calls.success.push(message), error: message => calls.errors.push(message) } },
    '@/lib/api/user': {
      getBonusHistory: async () => ({ data: [] }),
      switchBonus: async id => { calls.switches.push(id); return { meta: options.switchMeta || { code: 200 } }; },
    },
    '@/hooks/usePageSEO': { usePageSEO() {} },
    '@/components/StakePageHeader': { __esModule: true, default: ({ title }) => React.createElement('h1', null, title) },
    '@/components/statements/CustomDatePicker': { __esModule: true, default: () => null },
    '@/lib/currency': { formatAmount: value => `INR ${Number(value).toFixed(2)}`, getDefaultLocale: () => 'en-IN' },
    'react-i18next': { useTranslation: () => ({ t: key => (key === 'common.close' ? 'Close' : key) }) },
  // Error: the stubs throw this realm's errors, and lib/errors.ts tells them apart with `instanceof Error`, as in the browser.
  }, { window, document, localStorage, setTimeout, clearTimeout, Error });
  const Page = load('src/pages/Bonus.tsx').default;
  const view = render(React.createElement(MemoryRouter, { initialEntries: ['/bonus'] }, React.createElement(Page)));
  return { ...view, state, calls };
}
async function openAvailable(view) {
  fireEvent.click(view.getByRole('button', { name: 'Available', exact: true }));
  await waitFor(() => assert.equal(view.calls.queries.length > 0, true, 'bonusData was requested'));
}
const depositRows = view => view.queryAllByRole('button', { name: /bonus options?$/ });
const cardNames = view => view.queryAllByRole('article').map(card => card.querySelector('h3').textContent);
test.afterEach(() => { cleanup(); document.body.innerHTML = ''; document.body.style.overflow = ''; localStorage.clear(); });

test('the Available tab lists eligible deposits newest first, other bonuses below, and asks for depositRef', async () => {
  const view = harness();
  await openAvailable(view);
  await waitFor(() => assert.equal(depositRows(view).length, 2));
  assert.match(view.calls.queries[0], /\bdepositRef\b/);
  const [newest, older] = depositRows(view);
  assert.match(newest.textContent, /INR 500\.00/); assert.match(newest.textContent, /1 bonus option$/);
  assert.match(older.textContent, /INR 1000\.00/); assert.match(older.textContent, /3 bonus options$/);
  assert.match(older.textContent, /2026/, 'the deposit row shows its date');
  assert.deepEqual(cardNames(view), ['Bonus signup'], 'deposit cards wait behind their deposit row');
  const others = view.getByRole('heading', { name: 'Other Bonuses' });
  assert.ok(older.compareDocumentPosition(others) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING, 'other bonuses come below the deposit list');
});

test('a deposit opens only its own cards with the forfeit note; Back returns to the list', async () => {
  const view = harness();
  await openAvailable(view);
  await waitFor(() => assert.equal(depositRows(view).length, 2));
  fireEvent.click(depositRows(view)[1]);
  const back = view.getByRole('button', { name: 'Back to deposits' });
  assert.equal(document.activeElement, back, 'focus moves to Back when the deposit opens');
  assert.ok(view.getByText('Choose one bonus for this deposit. The other 2 bonuses will be forfeited.'));
  assert.deepEqual(cardNames(view), ['Bonus a1', 'Bonus a2', 'Bonus a3']);
  assert.equal(depositRows(view).length, 0); assert.equal(view.queryByRole('heading', { name: 'Other Bonuses' }), null);
  fireEvent.click(back);
  assert.equal(depositRows(view).length, 2);
  assert.equal(document.activeElement, depositRows(view)[1], 'focus returns to the deposit that was open');
  fireEvent.click(depositRows(view)[0]);
  assert.ok(view.getByText('Choose one bonus for this deposit.'));
  assert.doesNotMatch(view.container.textContent, /will be forfeited/);
  assert.deepEqual(cardNames(view), ['Bonus b1']);
});

test('with no active bonus, a card with siblings asks to confirm; activating returns to the list once the deposit is used', async () => {
  const view = harness({ onActivate(state, id) {
    state.bonuses = state.bonuses.filter(bonus => bonus.depositRef !== 'dr:1' || bonus.id === id).map(bonus => (bonus.id === id ? { ...bonus, status: 'active' } : bonus));
  } });
  await openAvailable(view);
  await waitFor(() => assert.equal(depositRows(view).length, 2));
  fireEvent.click(depositRows(view)[1]);
  const first = view.getAllByRole('article')[0];
  fireEvent.click(within(first).getByRole('button', { name: 'Activate Bonus' }));
  let dialog = view.getByRole('dialog', { name: 'Activate Bonus?' });
  assert.ok(dialog.textContent.includes('Activate Bonus a1? The other 2 bonuses from this deposit will be forfeited.'), dialog.textContent);
  assert.equal(view.calls.activations.length, 0, 'nothing is activated before the player confirms');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  assert.equal(view.queryByRole('dialog'), null); assert.equal(view.calls.activations.length, 0);
  fireEvent.click(within(view.getAllByRole('article')[0]).getByRole('button', { name: 'Activate Bonus' }));
  dialog = view.getByRole('dialog', { name: 'Activate Bonus?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Activate' }));
  await waitFor(() => assert.equal(view.calls.activations.length, 1));
  assert.deepEqual({ ...view.calls.activations[0] }, { bonusId: 'a1' });
  await waitFor(() => assert.equal(view.queryByRole('button', { name: 'Back to deposits' }), null, 'the used deposit closes'));
  assert.equal(view.queryByRole('dialog'), null);
  assert.equal(depositRows(view).length, 1); assert.match(depositRows(view)[0].textContent, /INR 500\.00/);
  assert.equal(view.calls.switches.length, 0); assert.deepEqual(view.calls.errors, []);
});

test('with an active bonus, activation first asks to forfeit it and names the deposit\'s other bonuses', async () => {
  const view = harness({ bonuses: [...fixtures(), raw('current', { status: 'active' })] });
  await openAvailable(view);
  await waitFor(() => assert.equal(depositRows(view).length, 2));
  fireEvent.click(depositRows(view)[1]);
  fireEvent.click(within(view.getAllByRole('article')[1]).getByRole('button', { name: 'Activate Bonus' }));
  let dialog = view.getByRole('dialog', { name: 'Forfeit Active Bonus?' });
  for (const text of ['Bonus current', 'Bonus a2', 'you must first forfeit your current active bonus', 'The other 2 bonuses from this deposit will also be forfeited.'])
    assert.ok(dialog.textContent.includes(text), text);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Forfeit and Activate' }));
  await waitFor(() => assert.deepEqual([...view.calls.switches], ['a2']));
  assert.equal(view.calls.activations.length, 0, 'switchBonus forfeits and activates in one call');
  await waitFor(() => assert.equal(view.queryByRole('dialog'), null));
  fireEvent.click(view.getByRole('button', { name: 'Back to deposits' }));
  fireEvent.click(within(view.getAllByRole('article')[0]).getByRole('button', { name: 'Activate Bonus' }));
  dialog = view.getByRole('dialog', { name: 'Forfeit Active Bonus?' });
  assert.ok(dialog.textContent.includes('Bonus signup'));
  assert.equal(dialog.textContent.includes('from this deposit'), false, 'a card from no deposit has no siblings to forfeit');
});

test('a card without siblings activates at once; First Deposit Required still comes first', async () => {
  const view = harness({ bonuses: [raw('signup', { type: 'signup' }), raw('locked', { firstDepositRequired: true, firstDepositMade: false }), raw('only', depositB())] });
  await openAvailable(view);
  await waitFor(() => assert.equal(cardNames(view).length, 2));
  fireEvent.click(within(view.getAllByRole('article')[0]).getByRole('button', { name: 'Activate Bonus' }));
  await waitFor(() => assert.equal(view.calls.activations.length, 1));
  assert.deepEqual({ ...view.calls.activations[0] }, { bonusId: 'signup' }); assert.equal(view.queryByRole('dialog'), null);
  await waitFor(() => assert.equal(view.calls.queries.length, 2, 'the list reloads after activation'));
  fireEvent.click(within(view.getAllByRole('article')[1]).getByRole('button', { name: 'Activate Bonus' }));
  assert.ok(view.getByRole('dialog', { name: 'First Deposit Required' }));
  fireEvent.click(view.getByRole('button', { name: 'Maybe Later' }));
  fireEvent.click(depositRows(view)[0]);
  fireEvent.click(within(view.getAllByRole('article')[0]).getByRole('button', { name: 'Activate Bonus' }));
  await waitFor(() => assert.equal(view.calls.activations.length, 2));
  assert.deepEqual({ ...view.calls.activations[1] }, { bonusId: 'only' });
});

test('while the backend sends no depositRef, every available card shows as today and nothing breaks', async () => {
  const view = harness({ withoutField: true });
  await openAvailable(view);
  await waitFor(() => assert.equal(cardNames(view).length, 5));
  assert.equal(depositRows(view).length, 0);
  assert.ok(view.getByRole('heading', { name: 'Your Bonuses - Ready to Activate' }));
  assert.equal(view.queryByRole('heading', { name: 'Other Bonuses' }), null);
  assert.deepEqual(view.calls.errors, []);
});

test('a backend without the depositRef field: the query is retried without it, once per page, and all cards show', async () => {
  for (const failure of [new Error(MISSING_FIELD), Object.assign(new Error('Request failed with status code 400'), { isAxiosError: true, response: { status: 400, data: { data: null, errors: [{ message: MISSING_FIELD }] } } })]) {
    const view = harness({ withoutField: true, failQuery: query => (/\bdepositRef\b/.test(query) ? failure : null) });
    await openAvailable(view);
    await waitFor(() => assert.equal(cardNames(view).length, 5));
    assert.equal(view.calls.queries.length, 2); assert.doesNotMatch(view.calls.queries[1], /\bdepositRef\b/);
    assert.deepEqual(view.calls.errors, [], 'the missing field is not shown as an error');
    fireEvent.click(within(view.getAllByRole('article')[2]).getByRole('button', { name: 'Activate Bonus' }));
    await waitFor(() => assert.equal(view.calls.queries.length, 3));
    assert.doesNotMatch(view.calls.queries[2], /\bdepositRef\b/, 'the reload does not ask again');
    cleanup();
  }
});

// The server refuses a pending card whose deposit already gave an active or completed card (a group the migration
// made); the page shows such cards disabled instead of offering Activate.
test('a deposit that already gave an active or completed bonus shows its pending cards disabled, with no Activate', async () => {
  for (const takenStatus of ['completed', 'active']) {
    const view = harness({ bonuses: [
      raw('taken', { depositRef: 'legacy:678', depositAmount: 2000, status: takenStatus }),
      raw('left-1', { depositRef: 'legacy:678', depositAmount: 2000 }), raw('left-2', { depositRef: 'legacy:678', depositAmount: 2000 }),
      raw('fresh', depositB()),
    ] });
    await openAvailable(view);
    await waitFor(() => assert.equal(view.queryAllByRole('button', { name: /Deposit INR/ }).length, 2));
    const takenRow = view.getByRole('button', { name: /INR 2000\.00/ });
    assert.match(takenRow.getAttribute('aria-label'), /bonus already taken$/); assert.match(takenRow.textContent, /Bonus already taken/);
    assert.match(view.getByRole('button', { name: /INR 500\.00/ }).getAttribute('aria-label'), /1 bonus option$/, 'other deposits stay open');
    fireEvent.click(takenRow);
    assert.ok(view.getByText('You already took a bonus from this deposit.'));
    assert.doesNotMatch(view.container.textContent, /will be forfeited/);
    const cards = view.getAllByRole('article');
    assert.deepEqual(cards.map(card => card.querySelector('h3').textContent), ['Bonus left-1', 'Bonus left-2']);
    for (const card of cards) {
      assert.equal(within(card).queryByRole('button'), null, 'no Activate or Claim');
      assert.match(card.textContent, /You already took a bonus from this deposit/);
    }
    fireEvent.click(view.getByRole('button', { name: 'Back to deposits' }));
    fireEvent.click(view.getByRole('button', { name: /INR 500\.00/ }));
    assert.ok(within(view.getAllByRole('article')[0]).getByRole('button', { name: 'Activate Bonus' }));
    assert.equal(view.calls.activations.length + view.calls.switches.length, 0);
    cleanup();
  }
});

test('the server\'s refusals reach the player as an error notice and the list is read again', async () => {
  for (const message of ['A bonus of this deposit was already taken', 'This bonus is no longer available']) {
    const view = harness({ bonuses: [raw('signup', { type: 'signup' })], onActivate() { throw new Error(message); } });
    await openAvailable(view);
    await waitFor(() => assert.equal(cardNames(view).length, 1));
    fireEvent.click(within(view.getAllByRole('article')[0]).getByRole('button', { name: 'Activate Bonus' }));
    await waitFor(() => assert.deepEqual([...view.calls.errors], [message]));
    await waitFor(() => assert.equal(view.calls.queries.length, 2, 'the stale card is read again'));
    assert.deepEqual(view.calls.success, []);
    cleanup();
  }
  for (const message of ['A bonus of this deposit was already taken', 'This bonus is no longer available']) {
    const view = harness({ bonuses: [raw('current', { status: 'active' }), raw('signup', { type: 'signup' })], switchMeta: { code: 400, message } });
    await openAvailable(view);
    await waitFor(() => assert.equal(cardNames(view).length, 1));
    fireEvent.click(within(view.getAllByRole('article')[0]).getByRole('button', { name: 'Activate Bonus' }));
    fireEvent.click(within(view.getByRole('dialog')).getByRole('button', { name: 'Forfeit and Activate' }));
    await waitFor(() => assert.deepEqual([...view.calls.errors], [message]));
    await waitFor(() => assert.equal(view.calls.queries.length, 2, 'the stale card is read again'));
    assert.equal(view.queryByRole('dialog'), null, 'a refused switch closes its modal');
    assert.deepEqual(view.calls.success, []);
    cleanup();
  }
});

test('nothing available still shows the empty state', async () => {
  const view = harness({ bonuses: [raw('current', { status: 'active' })] });
  await openAvailable(view);
  await waitFor(() => assert.ok(view.getByText('No available bonuses')));
  assert.equal(depositRows(view).length, 0); assert.equal(cardNames(view).length, 0);
});
