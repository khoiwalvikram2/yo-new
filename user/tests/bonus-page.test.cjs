// Bonus History (client spec, owner 2026-12-12) on /bonus: no Active or Available tabs, one table with a row per
// deposit (its cards share a depositRef) and a row per card no deposit created. View opens the row's cards; a card that
// can still be taken has Activate (Claim for instant cash), which asks to confirm, or with an active bonus first asks
// to forfeit it. One bonus per deposit: the server cancels the deposit's other cards.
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

const OPTIONAL_FIELDS = ['depositRef', 'activatedAt', 'wageringWallet'];
const unknownField = field => `Cannot query field "${field}" on type "UserBonus".`;
const PAST = '2026-01-01T00:00:00.000Z';
const FUTURE = '2099-01-01T00:00:00.000Z';
const ACTIVATED = '2026-12-02T10:00:00.000Z';
const raw = (id, extra = {}) => ({
  id, bonusAmount: 100, createdAt: '2026-12-01T10:00:00.000Z', awardedAt: '2026-12-01T10:00:00.000Z', completedAt: null, claimedAt: null,
  depositAmount: null, expiresAt: FUTURE, wageringAmount: 1000, fulfilledAmount: 0, status: 'pending', firstDepositRequired: false, firstDepositMade: true,
  currency: 'INR', distributionType: 'roll_over', domain: 'casino', type: 'deposit', activatedAt: null, wageringWallet: 'bonus',
  campaignDetails: { id: `campaign-${id}`, name: `Bonus ${id}`, type: 'deposit', domain: 'casino', status: 'active', currency: 'INR', wagering: 10, releaseType: 'bonus_amount_only' },
  depositRef: null, ...extra,
});
const depositA = extra => ({ depositRef: 'dr:1', depositAmount: 1000, awardedAt: '2026-12-01T10:00:00.000Z', ...extra });
const depositB = extra => ({ depositRef: 'wlp:2', depositAmount: 500, awardedAt: '2026-12-05T10:00:00.000Z', ...extra });
const fixtures = () => [
  raw('a1', depositA({ bonusAmount: 100 })), raw('a2', depositA({ bonusAmount: 200 })), raw('signup', { type: 'signup', bonusAmount: 150, awardedAt: '2026-12-03T10:00:00.000Z' }),
  raw('a3', depositA({ bonusAmount: 300 })), raw('b1', depositB({ bonusAmount: 50 })),
];
// The server takes a card: it becomes active and the deposit's other pending cards are cancelled.
const takeCard = (state, id) => {
  const chosen = state.bonuses.find(bonus => bonus.id === id);
  state.bonuses = state.bonuses.map(bonus => {
    if (bonus.id === id) return { ...bonus, status: 'active', activatedAt: ACTIVATED };
    if (chosen.depositRef && bonus.depositRef === chosen.depositRef && bonus.status === 'pending') return { ...bonus, status: 'cancelled' };
    return bonus;
  });
};

/**
 * `unknownFields`: fields this user-backend does not know yet. A query naming one is refused, as graphqlRequest throws
 * it (the first message, HTTP 200) or, with `http400`, as axios throws a validation failure with every message.
 */
function harness(options = {}) {
  const state = { bonuses: options.bonuses || fixtures() };
  const unknown = options.unknownFields || [];
  const calls = { queries: [], activations: [], switches: [], success: [], errors: [] };
  const graphqlRequest = async (query, variables) => {
    if (/activateBonus/.test(query)) {
      calls.activations.push(variables);
      const outcome = (options.onActivate || takeCard)(state, variables.bonusId);
      return { activateBonus: { meta: outcome?.meta || { code: 200 }, data: [{ id: variables.bonusId, status: 'active' }] } };
    }
    calls.queries.push(query);
    const named = unknown.filter(field => new RegExp(`\\b${field}\\b`).test(query));
    if (named.length) {
      if (options.http400) throw Object.assign(new Error('Request failed with status code 400'), { isAxiosError: true, response: { status: 400, data: { data: null, errors: named.map(field => ({ message: unknownField(field) })) } } });
      throw new Error(unknownField(named[0]));
    }
    if (options.failQuery) throw options.failQuery;
    const data = state.bonuses.map(bonus => {
      const copy = { ...bonus };
      for (const field of OPTIONAL_FIELDS) if (!new RegExp(`\\b${field}\\b`).test(query)) delete copy[field];
      return copy;
    });
    return { bonusData: { meta: { code: 200 }, data } };
  };
  const auth = { isAuthenticated: true, openAuthModal() {}, user: { id: 'player-1', playerType: 'REGULAR' }, syncWallet: async () => {} };
  const load = loader({
    '@/lib/auth': { useAuth: () => auth },
    '@/lib/graphqlClient': { graphqlRequest },
    '@/lib/notify': { notify: { success: message => calls.success.push(message), error: message => calls.errors.push(message) } },
    '@/lib/api/user': {
      switchBonus: async id => {
        calls.switches.push(id);
        if (options.switchError) throw new Error(options.switchError);
        if (options.switchMeta) return { meta: options.switchMeta };
        state.bonuses = state.bonuses.map(bonus => (bonus.status === 'active' ? { ...bonus, status: 'cancelled' } : bonus));
        takeCard(state, id);
        return { meta: { code: 200 } };
      },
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

const table = view => view.getByRole('table', { name: 'Bonus History' });
const bodyRows = view => [...table(view).querySelectorAll('tbody tr')];
// Date, Bonus Type, Deposit Amount, Bonus Amount, Status, ID (the Date and the View action are left out).
const rowCells = row => [...row.querySelectorAll('td')].slice(1, 6).map(cell => cell.textContent);
const tableCells = view => bodyRows(view).map(rowCells);
async function loaded(view, count) {
  await waitFor(() => assert.ok(view.queryByRole('table', { name: 'Bonus History' }) && bodyRows(view).length === count, `${count} rows`));
}
const rowById = (view, id) => bodyRows(view).find(row => row.querySelectorAll('td')[5].textContent === id);
function openView(view, id) {
  fireEvent.click(within(rowById(view, id)).getByRole('button', { name: /^View/ }));
  return view.getByRole('dialog', { name: 'Bonus Details' });
}
// The View modal's cards: Bonus Name, Bonus Amount, Status, Wagering, Dates, Action.
const cardRows = dialog => [...within(dialog).getByRole('table', { name: 'Bonuses' }).querySelectorAll('tbody tr')];
const cardRow = (dialog, name) => cardRows(dialog).find(row => row.querySelector('td').textContent === name);
test.afterEach(() => { cleanup(); document.body.innerHTML = ''; document.body.style.overflow = ''; localStorage.clear(); });

test('no Active or Available tabs: one row per deposit and per other card, newest first, asking for depositRef, activatedAt and wageringWallet', async () => {
  const view = harness();
  await loaded(view, 3);
  assert.equal(view.queryByRole('button', { name: 'Active Bonus' }), null);
  assert.equal(view.queryByRole('button', { name: 'Available', exact: true }), null);
  assert.deepEqual([...table(view).querySelectorAll('thead th')].map(th => th.textContent), ['Date', 'Bonus Type', 'Deposit Amount', 'Bonus Amount', 'Status', 'ID', 'Action']);
  for (const field of OPTIONAL_FIELDS) assert.match(view.calls.queries[0], new RegExp(`\\b${field}\\b`), field);
  assert.deepEqual(tableCells(view), [
    ['Deposit', 'INR 500.00', '', 'Available', '2'],
    ['Sign Up', '', 'INR 150.00', 'Available', 'signup'],
    ['Deposit', 'INR 1000.00', '', 'Available', '1'],
  ]);
  for (const row of bodyRows(view)) {
    assert.match(row.querySelector('td').textContent, /2026/, 'the row shows its date');
    assert.ok(within(row).getByRole('button', { name: /^View/ }));
  }
  assert.equal(view.queryByRole('button', { name: /^(Activate|Claim)/ }), null, 'nothing is activated from the table itself');
  assert.equal(view.queryByRole('button', { name: 'Claim Bonus' }), null);
  assert.deepEqual(view.calls.errors, []);
});

test('a deposit row shows the activated card\'s amount; statuses come from the cards, server-expired ones included', async () => {
  const view = harness({ bonuses: [
    raw('x1', { depositRef: 'dr:10', status: 'active', activatedAt: ACTIVATED, bonusAmount: 250, awardedAt: '2026-12-10T00:00:00.000Z' }), raw('x2', { depositRef: 'dr:10', status: 'cancelled', awardedAt: '2026-12-10T00:00:00.000Z' }),
    // A card made before activatedAt existed: completed counts as taken.
    raw('y1', { depositRef: 'dr:11', status: 'completed', activatedAt: null, bonusAmount: 300, awardedAt: '2026-12-09T00:00:00.000Z' }), raw('y2', { depositRef: 'dr:11', status: 'cancelled', awardedAt: '2026-12-09T00:00:00.000Z' }),
    raw('z1', { depositRef: 'dr:12', status: 'expired', activatedAt: ACTIVATED, bonusAmount: 70, awardedAt: '2026-12-08T00:00:00.000Z' }),
    raw('w1', { depositRef: 'dr:13', expiresAt: PAST, awardedAt: '2026-12-07T00:00:00.000Z' }), raw('w2', { depositRef: 'dr:13', status: 'expired', awardedAt: '2026-12-07T00:00:00.000Z' }),
    raw('v1', { depositRef: 'dr:14', status: 'cancelled', activatedAt: ACTIVATED, bonusAmount: 80, awardedAt: '2026-12-06T00:00:00.000Z' }), raw('v2', { depositRef: 'dr:14', status: 'cancelled', awardedAt: '2026-12-06T00:00:00.000Z' }),
    raw('s1', { type: 'signup', status: 'cancelled', bonusAmount: 40, awardedAt: '2026-12-05T00:00:00.000Z' }),
  ] });
  await loaded(view, 6);
  assert.deepEqual(tableCells(view).map(cells => cells.slice(2, 5)), [
    ['INR 250.00', 'Active', '10'], ['INR 300.00', 'Awarded', '11'], ['INR 70.00', 'Expired', '12'], ['', 'Expired', '13'], ['INR 80.00', 'Forfeited', '14'], ['INR 40.00', 'Forfeited', 's1'],
  ]);
  const dialog = openView(view, '13');
  assert.deepEqual(cardRows(dialog).map(row => row.querySelectorAll('td')[2].textContent), ['Expired', 'Expired']);
  assert.equal(within(dialog).queryByRole('button', { name: /^(Activate|Claim)/ }), null, 'an expired card cannot be activated');
});

test('View lists the row\'s cards with wagering and dates; only open cards of an untaken deposit offer Activate', async () => {
  const view = harness({ bonuses: [
    raw('a1', depositA({ bonusAmount: 100 })), raw('a2', depositA({ bonusAmount: 200, wageringAmount: 0, campaignDetails: { name: 'Bonus a2', type: 'deposit', wagering: null } })), raw('a3', depositA({ expiresAt: PAST })),
    raw('x1', { depositRef: 'dr:10', status: 'active', activatedAt: ACTIVATED, bonusAmount: 250, wageringAmount: 1250, fulfilledAmount: 500, awardedAt: '2026-12-10T00:00:00.000Z', campaignDetails: { name: 'Bonus x1', type: 'deposit', wagering: 5 } }),
    raw('x2', { depositRef: 'dr:10', awardedAt: '2026-12-10T00:00:00.000Z' }),
  ] });
  await loaded(view, 2);
  let dialog = openView(view, '1');
  assert.ok(dialog.textContent.includes('Choose one bonus for this deposit. The other bonus will be forfeited.'), dialog.textContent);
  assert.deepEqual([...within(dialog).getByRole('table', { name: 'Bonuses' }).querySelectorAll('thead th')].map(th => th.textContent), ['Bonus Name', 'Bonus Amount', 'Status', 'Wagering', 'Dates', 'Action']);
  const [first, second, third] = cardRows(dialog);
  assert.deepEqual([...first.querySelectorAll('td')].slice(0, 4).map(cell => cell.textContent), ['Bonus a1', 'INR 100.00', 'Available', '10x · INR 1000.00']);
  assert.match(first.querySelectorAll('td')[4].textContent, /Awarded.*2026.*Expires.*2099/);
  assert.ok(within(first).getByRole('button', { name: /^Activate/ }));
  assert.equal(second.querySelectorAll('td')[3].textContent, 'None', 'no wagering');
  assert.ok(within(second).getByRole('button', { name: /^Activate/ }));
  assert.equal(third.querySelectorAll('td')[2].textContent, 'Expired'); assert.equal(within(third).queryByRole('button'), null);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
  assert.equal(view.queryByRole('dialog'), null);
  dialog = openView(view, '10');
  const active = cardRow(dialog, 'Bonus x1');
  assert.equal(active.querySelectorAll('td')[2].textContent, 'Active');
  assert.match(active.querySelectorAll('td')[3].textContent, /^5x · INR 1250\.00.*INR 500\.00 \/ INR 1250\.00/);
  assert.equal(cardRow(dialog, 'Bonus x2').querySelectorAll('td')[2].textContent, 'Forfeited', 'its deposit already gave a bonus');
  assert.equal(within(dialog).queryByRole('button', { name: /^(Activate|Claim)/ }), null);
  assert.doesNotMatch(dialog.textContent, /Choose one bonus/);
});

// The page's own date format ('en-IN', as the currency stub says), with the time (owner 2026-12-14).
const withTime = iso => new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

test('View dates each card with the time it was awarded and expires, and a forfeited card with the time it was forfeited', async () => {
  const FORFEITED = '2026-12-02T10:00:05.000Z';
  const view = harness({ bonuses: [
    raw('x1', { depositRef: 'dr:10', status: 'active', activatedAt: ACTIVATED, awardedAt: '2026-12-01T10:00:00.000Z' }),
    raw('x2', { depositRef: 'dr:10', status: 'cancelled', completedAt: FORFEITED, awardedAt: '2026-12-01T10:00:00.000Z' }),
  ] });
  await loaded(view, 1);
  assert.match(view.calls.queries[0], /\bcompletedAt\b/, 'the forfeit time is asked for');
  const dialog = openView(view, '10');
  const dates = name => cardRow(dialog, name).querySelectorAll('td')[4].textContent;
  assert.equal(dates('Bonus x1'), `Awarded: ${withTime('2026-12-01T10:00:00.000Z')}Expires: ${withTime(FUTURE)}`);
  assert.equal(dates('Bonus x2'), `Awarded: ${withTime('2026-12-01T10:00:00.000Z')}Expires: ${withTime(FUTURE)}Forfeited: ${withTime(FORFEITED)}`);
});

test('the Activate confirmation gives the expiry with its time', async () => {
  const view = harness();
  await loaded(view, 3);
  const dialog = openView(view, '1');
  fireEvent.click(within(cardRow(dialog, 'Bonus a1')).getByRole('button', { name: /^Activate/ }));
  assert.equal(termValue(view.getByRole('dialog', { name: 'Activate Bonus?' }), 'Expiry'), withTime(FUTURE));
});

test('Activate asks to confirm with the bonus terms; Cancel returns to the cards; confirming activates and reads the list again', async () => {
  const view = harness();
  await loaded(view, 3);
  let dialog = openView(view, '1');
  fireEvent.click(within(cardRow(dialog, 'Bonus a1')).getByRole('button', { name: /^Activate/ }));
  let confirm = view.getByRole('dialog', { name: 'Activate Bonus?' });
  for (const text of ['Bonus Name', 'Bonus a1', 'Bonus Amount', 'INR 100.00', 'Wagering', '10x · INR 1000.00', 'Release Type', 'Bonus Amount Only', 'Expiry', '2099', 'The other 2 bonuses from this deposit will be forfeited.'])
    assert.ok(confirm.textContent.includes(text), text);
  assert.equal(view.calls.activations.length, 0, 'nothing is activated before the player confirms');
  fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
  assert.equal(view.queryByRole('dialog', { name: 'Activate Bonus?' }), null);
  dialog = view.getByRole('dialog', { name: 'Bonus Details' });
  fireEvent.click(within(cardRow(dialog, 'Bonus a2')).getByRole('button', { name: /^Activate/ }));
  confirm = view.getByRole('dialog', { name: 'Activate Bonus?' });
  assert.ok(confirm.textContent.includes('Bonus a2'));
  fireEvent.click(within(confirm).getByRole('button', { name: 'Activate' }));
  await waitFor(() => assert.equal(view.calls.activations.length, 1));
  assert.deepEqual({ ...view.calls.activations[0] }, { bonusId: 'a2' });
  await waitFor(() => assert.ok(view.calls.queries.length === 2 && view.queryByRole('dialog') === null, 'the list is read again and the modals close'));
  assert.deepEqual(rowCells(rowById(view, '1')).slice(2, 4), ['INR 200.00', 'Active']);
  assert.equal(view.calls.success.length, 1); assert.deepEqual(view.calls.errors, []); assert.equal(view.calls.switches.length, 0);
});

test('a card with no siblings still asks to confirm, without the forfeit line', async () => {
  const view = harness();
  await loaded(view, 3);
  const dialog = openView(view, 'signup');
  fireEvent.click(within(dialog).getByRole('button', { name: /^Activate/ }));
  const confirm = view.getByRole('dialog', { name: 'Activate Bonus?' });
  assert.ok(confirm.textContent.includes('Bonus signup'));
  assert.doesNotMatch(confirm.textContent, /will be forfeited/);
  fireEvent.click(within(confirm).getByRole('button', { name: 'Activate' }));
  await waitFor(() => assert.equal(view.calls.activations.length, 1));
  assert.deepEqual({ ...view.calls.activations[0] }, { bonusId: 'signup' });
});

test('with an active bonus, Activate first asks to forfeit it, with the same terms, and switches', async () => {
  const view = harness({ bonuses: [...fixtures(), raw('current', { type: 'signup', status: 'active', activatedAt: ACTIVATED, awardedAt: '2026-11-01T00:00:00.000Z' })] });
  await loaded(view, 4);
  const dialog = openView(view, '1');
  fireEvent.click(within(cardRow(dialog, 'Bonus a2')).getByRole('button', { name: /^Activate/ }));
  const forfeit = view.getByRole('dialog', { name: 'Forfeit Active Bonus?' });
  for (const text of ['Bonus current', 'Bonus a2', 'INR 200.00', 'you must first forfeit your current active bonus', '10x · INR 1000.00', 'Bonus Amount Only', '2099', 'The other 2 bonuses from this deposit will also be forfeited.'])
    assert.ok(forfeit.textContent.includes(text), text);
  assert.equal(view.queryByRole('dialog', { name: 'Activate Bonus?' }), null);
  fireEvent.click(within(forfeit).getByRole('button', { name: 'Forfeit and Activate' }));
  await waitFor(() => assert.deepEqual([...view.calls.switches], ['a2']));
  assert.equal(view.calls.activations.length, 0, 'switchBonus forfeits and activates in one call');
  await waitFor(() => assert.ok(view.calls.queries.length === 2 && view.queryByRole('dialog') === null, 'the list is read again and the modals close'));
  assert.deepEqual(rowCells(rowById(view, '1')).slice(2, 4), ['INR 200.00', 'Active']);
  assert.deepEqual(rowCells(rowById(view, 'current')).slice(3, 4), ['Forfeited']);
});

test('First Deposit Required still comes first; an instant cash card is claimed', async () => {
  const view = harness({ bonuses: [
    raw('locked', { type: 'signup', firstDepositRequired: true, firstDepositMade: false }),
    raw('cash', { type: 'direct_amount', distributionType: 'instant_cash', wageringAmount: 0, awardedAt: '2026-12-04T00:00:00.000Z', campaignDetails: { name: 'Bonus cash', type: 'direct_amount', wagering: 0 } }),
  ] });
  await loaded(view, 2);
  let dialog = openView(view, 'locked');
  fireEvent.click(within(dialog).getByRole('button', { name: /^Activate/ }));
  assert.ok(view.getByRole('dialog', { name: 'First Deposit Required' }));
  assert.equal(view.queryByRole('dialog', { name: 'Activate Bonus?' }), null);
  fireEvent.click(view.getByRole('button', { name: 'Maybe Later' }));
  fireEvent.click(within(view.getByRole('dialog', { name: 'Bonus Details' })).getByRole('button', { name: 'Close' }));
  dialog = openView(view, 'cash');
  fireEvent.click(within(dialog).getByRole('button', { name: /^Claim/ }));
  const confirm = view.getByRole('dialog', { name: 'Claim Bonus?' });
  assert.ok(confirm.textContent.includes('None'), 'no wagering');
  assert.doesNotMatch(confirm.textContent, /Wagering Wallet/, 'only a Roll Over card names a wagering wallet');
  fireEvent.click(within(confirm).getByRole('button', { name: 'Claim' }));
  await waitFor(() => assert.equal(view.calls.activations.length, 1));
  assert.deepEqual({ ...view.calls.activations[0] }, { bonusId: 'cash' });
});

test('the server\'s refusals reach the player as an error notice and the list is read again', async () => {
  const refusals = [
    { onActivate() { throw new Error('A bonus of this deposit was already taken'); }, message: 'A bonus of this deposit was already taken' },
    { onActivate() { return { meta: { code: 400, message: 'This bonus is no longer available' } }; }, message: 'This bonus is no longer available' },
  ];
  for (const { onActivate, message } of refusals) {
    const view = harness({ onActivate });
    await loaded(view, 3);
    fireEvent.click(within(openView(view, 'signup')).getByRole('button', { name: /^Activate/ }));
    fireEvent.click(within(view.getByRole('dialog', { name: 'Activate Bonus?' })).getByRole('button', { name: 'Activate' }));
    await waitFor(() => assert.deepEqual([...view.calls.errors], [message]));
    await waitFor(() => assert.equal(view.calls.queries.length, 2, 'the stale card is read again'));
    assert.equal(view.queryByRole('dialog', { name: 'Activate Bonus?' }), null, 'a refused activation closes its modal');
    assert.deepEqual(view.calls.success, []);
    cleanup();
  }
  for (const options of [{ switchMeta: { code: 400, message: 'Bonus not found or not in pending status' } }, { switchError: 'Bonus not found or not in pending status' }]) {
    const view = harness({ ...options, bonuses: [raw('current', { status: 'active', activatedAt: ACTIVATED }), raw('signup', { type: 'signup', awardedAt: '2026-12-03T10:00:00.000Z' })] });
    await loaded(view, 2);
    fireEvent.click(within(openView(view, 'signup')).getByRole('button', { name: /^Activate/ }));
    fireEvent.click(within(view.getByRole('dialog', { name: 'Forfeit Active Bonus?' })).getByRole('button', { name: 'Forfeit and Activate' }));
    await waitFor(() => assert.deepEqual([...view.calls.errors], ['Bonus not found or not in pending status']));
    await waitFor(() => assert.equal(view.calls.queries.length, 2, 'the stale card is read again'));
    assert.equal(view.queryByRole('dialog', { name: 'Forfeit Active Bonus?' }), null, 'a refused switch closes its modal');
    assert.deepEqual(view.calls.success, []);
    cleanup();
  }
});

test('a user-backend without depositRef, activatedAt and wageringWallet: asked again without them, remembered for the visit', async () => {
  const view = harness({ unknownFields: OPTIONAL_FIELDS });
  await loaded(view, 5);
  assert.equal(view.calls.queries.length, 4, 'one retry per field the server named');
  for (const field of OPTIONAL_FIELDS) assert.doesNotMatch(view.calls.queries[3], new RegExp(`\\b${field}\\b`));
  assert.deepEqual(view.calls.errors, [], 'the missing fields are not shown as errors');
  assert.deepEqual(tableCells(view).map(cells => cells[0]), ['Deposit', 'Sign Up', 'Deposit', 'Deposit', 'Deposit'], 'every card is its own row');
  fireEvent.click(within(openView(view, 'b1')).getByRole('button', { name: /^Activate/ }));
  fireEvent.click(within(view.getByRole('dialog', { name: 'Activate Bonus?' })).getByRole('button', { name: 'Activate' }));
  await waitFor(() => assert.equal(view.calls.queries.length, 5));
  for (const field of OPTIONAL_FIELDS) assert.doesNotMatch(view.calls.queries[4], new RegExp(`\\b${field}\\b`), 'the reload does not ask again');
  assert.deepEqual(rowCells(rowById(view, 'b1')).slice(2, 4), ['INR 50.00', 'Active'], 'an active card counts as activated without activatedAt');
});

test('a user-backend that knows depositRef but not activatedAt (HTTP 400): only activatedAt is dropped', async () => {
  const view = harness({ unknownFields: ['activatedAt'], http400: true, bonuses: [
    raw('a1', depositA({ status: 'active', bonusAmount: 120 })), raw('a2', depositA({ status: 'cancelled' })), raw('b1', depositB()),
  ] });
  await loaded(view, 2);
  assert.equal(view.calls.queries.length, 2);
  assert.match(view.calls.queries[1], /\bdepositRef\b/); assert.doesNotMatch(view.calls.queries[1], /\bactivatedAt\b/);
  assert.match(view.calls.queries[1], /\bwageringWallet\b/, 'a field the server knows is still asked for');
  assert.deepEqual(tableCells(view), [['Deposit', 'INR 500.00', '', 'Available', '2'], ['Deposit', 'INR 1000.00', 'INR 120.00', 'Active', '1']]);
  assert.deepEqual(view.calls.errors, []);
});

// Owner 2026-12-12: a Roll Over card's wagering wallet is 'bonus' (as before) or 'main': nothing goes to the bonus
// wallet, the player wagers from the main wallet (the server's wageringAmount, deposit x wagering), and the bonus is
// then paid into the main wallet. The View modal marks a main-wallet card under its wagering; a bonus-wallet card's
// cell stays as it was.
const termRows = dialog => [...dialog.querySelectorAll('.bon-terms-row')].map(row => [row.querySelector('dt').textContent, row.querySelector('dd').textContent]);
const termValue = (dialog, label) => termRows(dialog).find(([name]) => name === label)?.[1];
const wagerCell = (dialog, name) => cardRow(dialog, name).querySelectorAll('td')[3];
const mainCard = (id, extra = {}) => raw(id, depositA({ wageringWallet: 'main', wageringAmount: 7000, campaignDetails: { name: `Bonus ${id}`, type: 'deposit', wagering: 5, releaseType: 'bonus_amount_only' }, ...extra }));

test('a main-wallet card shows a Main Wallet line under its wagering and its terms say the bonus is paid to the main wallet', async () => {
  const view = harness({ bonuses: [mainCard('m1', { bonusAmount: 100 }), raw('m2', depositA({ bonusAmount: 200 })), raw('m3', depositA({ bonusAmount: 300, wageringWallet: null }))] });
  await loaded(view, 1);
  const dialog = openView(view, '1');
  const main = wagerCell(dialog, 'Bonus m1');
  assert.equal(main.querySelector('.bon-wager-wallet')?.textContent, 'Main Wallet');
  assert.equal(main.textContent, '5x · INR 7000.00Main Wallet', 'the server\'s wagering amount as it is, the wallet under it');
  for (const name of ['Bonus m2', 'Bonus m3']) {
    assert.equal(wagerCell(dialog, name).querySelector('.bon-wager-wallet'), null, name);
    assert.equal(wagerCell(dialog, name).textContent, '10x · INR 1000.00', `${name}: a bonus-wallet card is unchanged`);
  }
  fireEvent.click(within(cardRow(dialog, 'Bonus m1')).getByRole('button', { name: /^Activate/ }));
  let confirm = view.getByRole('dialog', { name: 'Activate Bonus?' });
  assert.deepEqual(termRows(confirm).map(([label]) => label), ['Bonus Name', 'Bonus Amount', 'Wagering', 'Wagering Wallet', 'Release Type', 'Expiry']);
  assert.equal(termValue(confirm, 'Wagering'), '5x · INR 7000.00');
  assert.equal(termValue(confirm, 'Wagering Wallet'), 'Main Wallet');
  assert.equal(termValue(confirm, 'Release Type'), 'Paid to Main Wallet');
  fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
  for (const name of ['Bonus m2', 'Bonus m3']) {
    fireEvent.click(within(cardRow(view.getByRole('dialog', { name: 'Bonus Details' }), name)).getByRole('button', { name: /^Activate/ }));
    confirm = view.getByRole('dialog', { name: 'Activate Bonus?' });
    assert.equal(termValue(confirm, 'Wagering Wallet'), 'Bonus Wallet', name);
    assert.equal(termValue(confirm, 'Release Type'), 'Bonus Amount Only', name);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
  }
});

test('an active main-wallet card keeps its wagering progress under the Main Wallet line; switching to one names the wallet', async () => {
  const view = harness({ bonuses: [
    mainCard('x1', { depositRef: 'dr:10', status: 'active', activatedAt: ACTIVATED, fulfilledAmount: 3500, awardedAt: '2026-12-10T00:00:00.000Z' }),
    mainCard('n1', { depositRef: 'dr:11', awardedAt: '2026-12-11T00:00:00.000Z' }),
  ] });
  await loaded(view, 2);
  let dialog = openView(view, '10');
  const active = wagerCell(dialog, 'Bonus x1');
  assert.match(active.textContent, /^5x · INR 7000\.00Main Wallet.*INR 3500\.00 \/ INR 7000\.00$/);
  assert.ok(active.querySelector('.bon-progress'), 'the progress bar');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
  dialog = openView(view, '11');
  fireEvent.click(within(cardRow(dialog, 'Bonus n1')).getByRole('button', { name: /^Activate/ }));
  const forfeit = view.getByRole('dialog', { name: 'Forfeit Active Bonus?' });
  assert.equal(termValue(forfeit, 'Wagering Wallet'), 'Main Wallet');
  assert.equal(termValue(forfeit, 'Release Type'), 'Paid to Main Wallet');
  // The active card being forfeited is a main-wallet card too: nothing is taken from a wallet.
  assert.ok(forfeit.textContent.includes('Nothing is taken from your wallets'), 'forfeiting a main-wallet card takes nothing');
  assert.equal(forfeit.textContent.includes('removed from your bonus wallet'), false, 'no bonus wallet wording for a main-wallet card');
});

test('a user-backend without wageringWallet: asked again without it, every card is a bonus-wallet card', async () => {
  for (const http400 of [false, true]) {
    const view = harness({ unknownFields: ['wageringWallet'], http400, bonuses: [mainCard('m1')] });
    await loaded(view, 1);
    assert.equal(view.calls.queries.length, 2, 'one retry');
    assert.match(view.calls.queries[1], /\bdepositRef\b/); assert.match(view.calls.queries[1], /\bactivatedAt\b/);
    assert.doesNotMatch(view.calls.queries[1], /\bwageringWallet\b/);
    assert.deepEqual(view.calls.errors, [], 'the missing field is not shown as an error');
    const dialog = openView(view, '1');
    assert.equal(wagerCell(dialog, 'Bonus m1').querySelector('.bon-wager-wallet'), null);
    fireEvent.click(within(cardRow(dialog, 'Bonus m1')).getByRole('button', { name: /^Activate/ }));
    const confirm = view.getByRole('dialog', { name: 'Activate Bonus?' });
    assert.equal(termValue(confirm, 'Wagering Wallet'), 'Bonus Wallet');
    assert.equal(termValue(confirm, 'Release Type'), 'Bonus Amount Only');
    cleanup();
  }
});

test('any other failure to read the list is shown', async () => {
  const view = harness({ failQuery: new Error('Unauthorized') });
  await waitFor(() => assert.deepEqual([...view.calls.errors], ['Unauthorized']));
  assert.equal(view.calls.queries.length, 1);
});

test('nothing yet shows the empty state', async () => {
  const view = harness({ bonuses: [] });
  await waitFor(() => assert.ok(view.queryByText('No bonus history'), 'empty state'));
  assert.equal(view.queryByRole('table'), null);
});

test('the filters narrow the table: every date by default, status and search', async () => {
  const view = harness({ bonuses: [...fixtures(), raw('old', { type: 'signup', status: 'completed', activatedAt: ACTIVATED, awardedAt: '2025-06-01T00:00:00.000Z' })] });
  await loaded(view, 4);
  assert.equal(rowCells(bodyRows(view)[3])[4], 'old', 'last year\'s bonus is listed by default');
  fireEvent.change(view.getByRole('combobox', { name: 'Status' }), { target: { value: 'awarded' } });
  assert.deepEqual(tableCells(view).map(cells => cells[4]), ['old']);
  fireEvent.change(view.getByRole('combobox', { name: 'Status' }), { target: { value: 'all' } });
  fireEvent.change(view.getByRole('textbox', { name: 'Search bonuses' }), { target: { value: 'sign up' } });
  assert.deepEqual(tableCells(view).map(cells => cells[4]), ['signup', 'old']);
  fireEvent.change(view.getByRole('textbox', { name: 'Search bonuses' }), { target: { value: 'nothing like it' } });
  await waitFor(() => assert.ok(view.queryByText('No results found'), 'no match'));
});
