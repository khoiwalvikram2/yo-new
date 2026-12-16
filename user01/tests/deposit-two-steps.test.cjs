// Deposit in two steps (owner 2026-12-16): first the amount; then, on one step, the payment method types, every account
// of the open type one below the other (copy buttons, the QR with full screen / share / download; no account cards to
// choose from), the payment proof and the UTR. With two or more accounts the player marks the one they paid to.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement,
  HTMLInputElement: dom.window.HTMLInputElement, Event: dom.window.Event, CustomEvent: dom.window.CustomEvent, localStorage: dom.window.localStorage })) {
  Object.defineProperty(globalThis, key, { configurable: true, value });
}
dom.window.HTMLDialogElement.prototype.showModal = function() { this.open = true; };
dom.window.HTMLDialogElement.prototype.close = function() { this.open = false; };
const clipboard = [];
Object.defineProperty(dom.window.navigator, 'clipboard', { configurable: true, value: { writeText: async text => { clipboard.push(text); } } });
const React = require('react');
const { MemoryRouter } = require('react-router-dom');
const { render, cleanup, fireEvent, act, waitFor, within } = require('@testing-library/react');
const { loader } = require('./load-source.cjs');

const ok = data => ({ meta: { code: 200 }, data });
const plain = value => JSON.parse(JSON.stringify(value));
const globals = { window: dom.window, document: dom.window.document, navigator: dom.window.navigator, localStorage: dom.window.localStorage, Node: dom.window.Node,
  HTMLInputElement: dom.window.HTMLInputElement, getComputedStyle: dom.window.getComputedStyle.bind(dom.window), CustomEvent: dom.window.CustomEvent,
  URL: dom.window.URL, Image: dom.window.Image, setTimeout, clearTimeout, setInterval, clearInterval };
test.afterEach(() => { cleanup(); document.body.innerHTML = ''; document.body.style.overflow = ''; clipboard.length = 0; });

const appStubs = {
  'react-i18next': { useTranslation: () => ({ t: (key, options = {}) => options.defaultValue ?? key }) },
  '@/lib/auth': { useAuth: () => ({ user: { id: 7, playerType: 'REGULAR', username: 'fixture-player' }, refreshUser: async () => undefined }) },
  '@/hooks/useAppSettings': { usePaymentConfig: () => ({ depositMin: null, depositMax: null, depositFeePercent: 0 }), useParsedSettings: () => ({ hideDW: false }), useLogo: () => ({ siteTitle: 'Fixture' }) },
  '@/hooks/usePageSEO': { usePageSEO() {} },
  '@/lib/request': { requestWithToast: fn => fn() },
  '@/components/animations/ConfettiBurst': { __esModule: true, default: () => null },
  html2canvas: { __esModule: true, default: async () => ({ width: 400, height: 200, toDataURL: () => 'data:image/png;base64,Zml4dHVyZQ==' }) },
};
const QR = 'data:image/png;base64,UVJGSVhUVVJF';
const upiAccount = { id: 'u1', type: 'upi', upiId: 'fixture@ptyes', displayName: 'PALLAPU', qrUrl: QR, minAmount: 100, maxAmount: 100000 };
const bankAccount = { id: 'b1', type: 'bank', accountNumber: '1234567890', ifscCode: 'HDFC0001234', bankName: 'Fixture Bank', accountHolderName: 'Fixture Owner',
  displayName: 'Fixture Bank', minAmount: 100, maxAmount: 100000 };
const gatewayAccount = { id: 'g1', type: 'gateway', displayName: 'UPI (Instant)', minAmount: 100, maxAmount: 100000 };
const secondUpi = { id: 'u2', type: 'upi', upiId: 'balaji@iob', displayName: 'BALAJI TRADER', minAmount: 100, maxAmount: 100000 };

function depositPage(accounts = [upiAccount, bankAccount]) {
  const calls = { deposits: [] };
  const api = {
    getAdminAccounts: async () => ok(accounts),
    getAdminDepositRequests: async () => ok([]),
    createAdminDeposit: async payload => {
      calls.deposits.push(payload);
      return ok([{ id: 'dep-91', amount: payload.amount, status: 'PENDING', createdAt: '2026-12-16T10:00:00Z', utr: payload.txnRef ?? null, method: 'UPI',
        cryptoAmount: null, cryptoRate: null, cryptoNetwork: null, cryptoBonusAmount: null }]);
    },
    createWelivepayDeposit: async () => ok({ orderId: 'WLP-1', paymentLink: 'https://pay.example/1', hostedUrl: null, qrImage: '' }),
    getWelivepayDepositStatus: async () => ok({ status: 'pending' }),
  };
  const stubs = { ...appStubs, '@/lib/api/user': api };
  const load = loader(stubs, globals);
  stubs['@/components/deposit'] = load('src/components/deposit/index.ts');
  const Page = load('src/pages/Deposit.tsx').default;
  const view = render(React.createElement(MemoryRouter, null, React.createElement(Page)));
  return { view, calls };
}
async function toPayment(view, amount = '5000') {
  fireEvent.change(view.getByPlaceholderText('Enter amount'), { target: { value: amount } });
  await waitFor(() => assert.equal(view.getByRole('button', { name: 'Continue' }).disabled, false));
  fireEvent.click(view.getByRole('button', { name: 'Continue' }));
  return waitFor(() => view.getByRole('heading', { name: 'Choose a payment method' }));
}
// The method types (owner 2026-12-16): UPI, Bank Account, Crypto, Payment Gateway; a type shows its accounts
const types = view => [...view.container.querySelectorAll('.dep-types .dep-type')];
const typeNames = view => types(view).map(node => node.textContent.trim());
const typeButton = (view, name) => types(view).find(node => node.textContent.trim() === name);
// The accounts of the open type, each in its own pay box
const boxes = view => [...view.container.querySelectorAll('.dep-paybox')];
const boxNames = view => boxes(view).map(node => node.querySelector('.dep-paybox-name').textContent);
const boxOf = (view, name) => boxes(view).find(node => node.querySelector('.dep-paybox-name').textContent === name);

test('two steps: Amount, then Payment with the method types and the first type\'s account details on the same step', async () => {
  const { view, calls } = depositPage();
  assert.deepEqual([...view.container.querySelectorAll('.dep-step-label')].map(node => node.textContent), ['Amount', 'Payment']);
  await toPayment(view);
  assert.equal(view.queryByRole('button', { name: 'Proceed' }), null, 'no third step to proceed to');
  assert.equal(Boolean(view.container.querySelector('.dep-amount-strip')), false, 'no amount strip above the cards (owner 2026-12-16)');
  assert.ok(view.getByRole('button', { name: /Change amount/ }), 'the way back to the amount stays');
  assert.equal(view.container.querySelector('.dep-filters'), null, 'the cards replace the category filters');
  assert.deepEqual(typeNames(view), ['UPI', 'Bank Account'], 'the types with an account for the amount, in the owner order');
  assert.equal(typeButton(view, 'UPI').getAttribute('aria-pressed'), 'true', 'the first type is open');
  assert.equal(Boolean(view.queryByText('Choose an account')), false, 'no account cards (owner 2026-12-16)');
  assert.equal(Boolean(view.container.querySelector('.dep-accounts')), false, 'no account cards');
  assert.deepEqual(boxNames(view), ['PALLAPU'], 'the open type shows its account right away');
  assert.equal(Boolean(view.queryByRole('radio')), false, 'one account: nothing to mark');

  const box = view.container.querySelector('.dep-paybox');
  assert.ok(box, 'the chosen account in one box');
  for (const [label, value] of [['UPI ID', 'fixture@ptyes'], ['Display Name', 'PALLAPU']]) {
    assert.ok(box.textContent.includes(label) && box.textContent.includes(value), label);
    fireEvent.click(within(box).getByRole('button', { name: `Copy ${label}` }));
  }
  await waitFor(() => assert.deepEqual(clipboard, ['fixture@ptyes', 'PALLAPU']));
  assert.equal(within(box).getByRole('img', { name: 'Payment QR' }).getAttribute('src'), QR);
  const download = within(box).getByRole('link', { name: 'Download QR' });
  assert.equal(download.getAttribute('href'), QR);
  assert.ok(download.hasAttribute('download'));
  fireEvent.click(within(box).getByRole('button', { name: 'View QR full screen' }));
  const zoom = await waitFor(() => view.getByRole('dialog', { name: 'Payment QR' }));
  assert.equal(zoom.querySelector('img').getAttribute('src'), QR);

  const proof = view.getByLabelText('Upload Your Payment Proof');
  assert.equal(proof.type, 'file');
  assert.ok(view.getByRole('button', { name: 'Choose file' }));
  assert.ok(view.container.textContent.includes('No file chosen'));
  const utr = view.getByLabelText('Unique Transaction Reference (UTR)');
  assert.equal(utr.placeholder, 'Enter UTR number');
  const submit = view.getByRole('button', { name: 'Confirm Deposit' });
  assert.equal(submit.disabled, true, 'UTR or screenshot first');
  fireEvent.change(utr, { target: { value: 'UTR555' } });
  assert.equal(submit.disabled, false);
  await act(async () => { fireEvent.click(submit); });
  assert.deepEqual(plain(calls.deposits), [{ accountId: 'u1', amount: 5000, txnRef: 'UTR555', type: 'upi' }]);
});

test('the Bank Account type shows the bank accounts, and the chosen bank its rows with copy buttons', async () => {
  const { view } = depositPage();
  await toPayment(view);
  fireEvent.click(typeButton(view, 'Bank Account'));
  assert.equal(typeButton(view, 'Bank Account').getAttribute('aria-pressed'), 'true');
  assert.equal(typeButton(view, 'UPI').getAttribute('aria-pressed'), 'false');
  assert.deepEqual(boxNames(view), ['Fixture Bank']);
  const box = view.container.querySelector('.dep-paybox');
  for (const [label, value] of [['Bank Name', 'Fixture Bank'], ['Account Holder', 'Fixture Owner'], ['Account Number', '1234567890'], ['IFSC Code', 'HDFC0001234']]) {
    assert.ok(box.textContent.includes(value), label);
    assert.ok(within(box).getByRole('button', { name: `Copy ${label}` }), label);
  }
  assert.ok(!box.textContent.includes('fixture@ptyes'), 'the UPI rows are gone');
  assert.ok(view.getByLabelText('Unique Transaction Reference (UTR)'));
});

test('the Payment Gateway type shows Proceed and no proof fields', async () => {
  const { view } = depositPage([gatewayAccount, upiAccount]);
  await toPayment(view);
  assert.deepEqual(typeNames(view), ['UPI', 'Payment Gateway']);
  fireEvent.click(typeButton(view, 'Payment Gateway'));
  assert.equal(Boolean(view.container.querySelector('.dep-accounts')), false, 'one gateway: no card to choose');
  assert.ok(view.getByText('UPI (Instant)', { selector: 'h4' }), 'the gateway is named');
  assert.equal(view.getByRole('button', { name: 'Proceed' }).disabled, false);
  assert.equal(Boolean(view.container.querySelector('input[type="file"]')), false);
  assert.equal(Boolean(view.queryByRole('button', { name: 'Confirm Deposit' })), false);
  fireEvent.click(typeButton(view, 'UPI'));
  assert.equal(Boolean(view.queryByRole('button', { name: 'Proceed' })), false);
  assert.ok(view.getByRole('button', { name: 'Confirm Deposit' }));
});

test('a type with two accounts shows both, one below the other; the one marked as paid is the one recorded', async () => {
  const { view, calls } = depositPage([bankAccount, upiAccount, secondUpi]);
  await toPayment(view);
  assert.deepEqual(typeNames(view), ['UPI', 'Bank Account']);
  assert.deepEqual(boxNames(view), ['PALLAPU', 'BALAJI TRADER'], 'every UPI account, one by one');
  assert.ok(boxOf(view, 'PALLAPU').textContent.includes('fixture@ptyes'), 'each with its own details');
  assert.ok(boxOf(view, 'BALAJI TRADER').textContent.includes('balaji@iob'), 'each with its own details');
  const paid = name => within(boxOf(view, name)).getByRole('radio', { name: 'Paid to this account' });
  assert.equal(paid('PALLAPU').checked, true, 'the first is marked for the player');
  fireEvent.click(paid('BALAJI TRADER'));
  assert.equal(paid('BALAJI TRADER').checked, true);
  assert.equal(paid('PALLAPU').checked, false);
  fireEvent.click(typeButton(view, 'Bank Account'));
  assert.deepEqual(boxNames(view), ['Fixture Bank']);
  fireEvent.click(typeButton(view, 'UPI'));
  assert.equal(paid('BALAJI TRADER').checked, true, 'coming back to a type keeps the account marked there');
  fireEvent.change(view.getByLabelText('Unique Transaction Reference (UTR)'), { target: { value: 'UTR777' } });
  await act(async () => { fireEvent.click(view.getByRole('button', { name: 'Confirm Deposit' })); });
  assert.deepEqual(plain(calls.deposits), [{ accountId: 'u2', amount: 5000, txnRef: 'UTR777', type: 'upi' }]);
});

test('two payment gateways are still cards to choose from: a gateway has no details to list', async () => {
  const second = { ...gatewayAccount, id: 'g2', displayName: 'Cards (Instant)' };
  const { view } = depositPage([gatewayAccount, second]);
  await toPayment(view);
  const cardOf = name => view.getByText(name, { selector: 'h4' }).closest('.dep-method');
  assert.deepEqual([...view.container.querySelectorAll('.dep-accounts .dep-method h4')].map(node => node.textContent), ['UPI (Instant)', 'Cards (Instant)']);
  fireEvent.click(cardOf('Cards (Instant)'));
  assert.equal(cardOf('Cards (Instant)').getAttribute('aria-pressed'), 'true');
  assert.equal(view.getByRole('button', { name: 'Proceed' }).disabled, false);
});
