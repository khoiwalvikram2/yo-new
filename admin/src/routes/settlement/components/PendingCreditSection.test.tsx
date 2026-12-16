import { afterEach, beforeEach, test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { DocumentNode } from 'graphql';
import { PendingCreditSection } from './PendingCreditSection';
import { SettlementHistorySection } from './SettlementHistorySection';
import type { PendingSettlement, SettlementHistoryRow } from '../settlementModel';

/* CREDIT is back in the settlement centre (owner, 2026-12-13): the players' whole P/L since the last settlement,
   settled in full (no partial amount), which records the settlement and moves no chips. */
const mock = vi.hoisted(() => ({
  mutations: [] as string[],
  result: { data: { settleAgent: { success: true, message: 'Settled' } } } as unknown,
  mutate: vi.fn(),
  success: vi.fn(), error: vi.fn(),
}));
function operation(doc: DocumentNode) { const definition = doc.definitions.find(item => item.kind === 'OperationDefinition'); return definition?.kind === 'OperationDefinition' ? definition.name?.value || '' : ''; }
vi.mock('@apollo/client', async importOriginal => ({ ...(await importOriginal<typeof import('@apollo/client')>()),
  useMutation: (doc: DocumentNode) => { mock.mutations.push(operation(doc)); return [mock.mutate, { loading: false }]; },
  useQuery: () => ({ data: undefined, loading: false }),
}));
vi.mock('@/shared/core/CurrencyContext', () => ({ useCurrency: () => ({ formatAmount: (amount: number) => `₹${amount.toFixed(2)}`, convertFromWhitelabelCurrency: (amount: number) => amount * 2 }) }));
vi.mock('@/shared/core/useFormatDate', () => ({ useFormatDate: () => ({ formatDateTime: (date: string) => `at ${date}`, formatDate: (date: string) => `on ${date}` }) }));
vi.mock('@/shared/services/notification', () => ({ notify: { success: mock.success, error: mock.error } }));

const window1 = { periodFrom: '2026-12-01T00:00:00.000Z', periodTo: '2026-12-13T09:30:00.000Z' };
// Players lost 600 on sports and 25 on casino: the agent pays you 625.
const owes: PendingSettlement = { agentId: 'c1', agent: { id: 'c1', username: 'Credit Partner', schemeType: 'CREDIT' }, schemeType: 'CREDIT', settlementType: 'CREDIT', pendingAmount: -625, settlementDirection: 'FROM_AGENT', ...window1, lastSettlementDate: '2026-11-30T10:00:00.000Z',
  settlementBreakdownByDomain: [{ domain: 'sports', amount: -600, percentage: 96, shareRate: 100, agentShare: 600, cutAmount: 0, cutPercentage: 0 }, { domain: 'casino', amount: -25, percentage: 4, shareRate: 100, agentShare: 25, cutAmount: 0, cutPercentage: 0 }] };
// Players won 200: you pay the agent.
const owed: PendingSettlement = { agentId: 'c2', agent: { id: 'c2', username: 'Winner Partner', schemeType: 'CREDIT' }, schemeType: 'CREDIT', settlementType: 'CREDIT', pendingAmount: 200, settlementDirection: 'TO_AGENT', ...window1, lastSettlementDate: null, settlementBreakdownByDomain: [] };
const settled: PendingSettlement = { agentId: 'c3', agent: { id: 'c3', username: 'Square Partner', schemeType: 'CREDIT' }, schemeType: 'CREDIT', settlementType: 'CREDIT', pendingAmount: 0, settlementDirection: 'NONE', ...window1, settlementBreakdownByDomain: [] };

beforeEach(() => { mock.mutations = []; mock.result = { data: { settleAgent: { success: true, message: 'Settled' } } }; mock.mutate.mockReset(); mock.mutate.mockImplementation(async () => mock.result); mock.success.mockClear(); mock.error.mockClear(); });
afterEach(cleanup);
const rowOf = (name: string) => screen.getByText(name).closest('tr')!;
function mount(rows: PendingSettlement[], onSettled = vi.fn(async () => undefined), isAgent = false) {
  render(<MemoryRouter><PendingCreditSection isAgent={isAgent} rows={rows} onSettled={onSettled} /></MemoryRouter>);
  return onSettled;
}

test('a CREDIT row shows its unsettled P/L as a size with who pays in plain words, its window and its last settlement', () => {
  mount([owes, owed, settled]);
  const table = screen.getByRole('table', { name: 'Pending credit settlements' });
  for (const name of ['Agent', 'Unsettled P/L', 'Window', 'Last Settlement', 'Actions']) assert.ok(within(table).getByRole('columnheader', { name }), name);
  // −625 converted ×2 by the mocked currency: the size, the direction, and why.
  assert.ok(within(rowOf('Credit Partner')).getByText('₹1250.00'));
  assert.ok(within(rowOf('Credit Partner')).getByText('Agent pays you'));
  assert.ok(within(rowOf('Credit Partner')).getByText('Players lost'));
  assert.ok(within(rowOf('Credit Partner')).getByText(`at ${owes.lastSettlementDate}`));
  assert.ok(within(rowOf('Winner Partner')).getByText('₹400.00'));
  assert.ok(within(rowOf('Winner Partner')).getByText('You pay agent'));
  assert.ok(within(rowOf('Winner Partner')).getByText('Players won'));
  assert.ok(within(rowOf('Winner Partner')).getByText('Never'));
  // Nothing to settle: the button is off (the backend refuses a 0 settle).
  assert.equal(within(rowOf('Square Partner')).getByRole('button', { name: 'Settle' }).hasAttribute('disabled'), true);
  assert.equal(within(rowOf('Credit Partner')).getByRole('button', { name: 'Settle' }).hasAttribute('disabled'), false);
});

test('a CREDIT row expands to the players\' P/L per domain, with no share rate or platform cut (the whole P/L is the agent\'s)', () => {
  mount([owes]);
  fireEvent.click(within(rowOf('Credit Partner')).getByRole('button', { name: /Expand/ }));
  assert.ok(screen.getByText('Sports')); assert.ok(screen.getByText('₹-1200.00')); assert.ok(screen.getByText('Casino')); assert.ok(screen.getByText('₹-50.00'));
  assert.equal(screen.queryByText(/Platform cut/) === null, true, 'no platform cut'); assert.equal(screen.queryByText(/Rate/) === null, true, 'no share rate');
});

test('Settle confirms the full amount (no amount field) and calls settleAgent with the agent id, the window\'s periodTo and no partial amount', async () => {
  const onSettled = mount([owes, owed]);
  fireEvent.click(within(rowOf('Credit Partner')).getByRole('button', { name: 'Settle' }));
  const dialog = screen.getByRole('dialog', { name: 'Settle with Credit Partner' });
  assert.ok(within(dialog).getByText('₹1250.00')); assert.ok(within(dialog).getByText('Agent pays you · players lost'));
  assert.ok(within(dialog).getByText(/No chips move/));
  assert.equal(within(dialog).queryByLabelText(/Amount/) === null, true, 'CREDIT settles the whole window: no amount to type');
  // Notes are required for the audit trail, as for SHARING.
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm Settlement' }));
  assert.ok(await within(dialog).findByText('Notes must be at least 3 characters'));
  assert.equal(mock.mutate.mock.calls.length, 0);
  fireEvent.change(within(dialog).getByRole('textbox', { name: /Notes/ }), { target: { value: '  cash received  ' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm Settlement' }));
  await waitFor(() => assert.equal(mock.mutate.mock.calls.length, 1));
  assert.deepEqual(mock.mutate.mock.calls[0][0], { variables: { input: { agentId: 'c1', settlementType: 'CREDIT', amount: 625, direction: 'FROM_AGENT', notes: 'cash received', periodTo: '2026-12-13T09:30:00.000Z' } } });
  assert.deepEqual(mock.mutations, mock.mutations.map(() => 'SettleAgent'));
  await waitFor(() => assert.equal(onSettled.mock.calls.length, 1));
  assert.equal(mock.success.mock.calls.length, 1);
  await waitFor(() => assert.equal(screen.queryByRole('dialog') === null, true, 'the dialog closes'));
});

test('a refused settle keeps the dialog open with the server\'s reason and does not refresh the list', async () => {
  mock.result = { data: { settleAgent: { success: false, message: 'Nothing to settle' } } };
  const onSettled = mount([owed], vi.fn(async () => undefined), true);
  fireEvent.click(within(rowOf('Winner Partner')).getByRole('button', { name: 'Settle' }));
  const dialog = screen.getByRole('dialog', { name: 'Settle with Winner Partner' });
  assert.ok(within(dialog).getByText('You pay agent · players won'));
  fireEvent.change(within(dialog).getByRole('textbox', { name: /Notes/ }), { target: { value: 'paid by bank' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm Settlement' }));
  assert.ok(await within(dialog).findByText('Nothing to settle'));
  assert.equal(mock.mutate.mock.calls[0][0].variables.input.direction, 'TO_AGENT');
  assert.equal(mock.mutate.mock.calls[0][0].variables.input.amount, 200);
  assert.equal(onSettled.mock.calls.length, 0);
});

test('an empty list says so, for the admin and for a CREDIT agent\'s sub-agents', () => {
  mount([]); assert.ok(screen.getByText('No pending credit settlements'));
  cleanup(); mount([], undefined, true); assert.ok(screen.getByText('No sub-agents with pending credit settlements'));
});

test('settlement history lists CREDIT settlements as Credit with who paid in plain words, and the type filter has Credit', () => {
  const base = { periodFrom: '2026-12-01T00:00:00.000Z', periodTo: '2026-12-13T09:30:00.000Z', createdAt: '2026-12-13T09:31:00.000Z', status: 'POSTED' };
  const history: SettlementHistoryRow[] = [
    { ...base, id: 'h1', agentId: 'c1', agent: { username: 'Credit Partner', schemeType: 'CREDIT' }, totalAmount: -625, direction: 'FROM_AGENT' },
    { ...base, id: 'h2', agentId: 's1', agent: { username: 'Sharing Partner', schemeType: 'SHARING' }, totalAmount: 100, direction: 'TO_AGENT' },
  ];
  render(<MemoryRouter><SettlementHistorySection isAgent={false} settlements={history} /></MemoryRouter>);
  const table = screen.getByRole('table', { name: 'Settlement History' });
  // Two Credit badges: the agent's scheme and the settlement's type.
  assert.equal(within(rowOf('Credit Partner')).getAllByText('Credit').length, 2); assert.ok(within(rowOf('Credit Partner')).getByText('Agent pays you'));
  // SHARING rows read as before.
  assert.ok(within(rowOf('Sharing Partner')).getByText('P&L')); assert.ok(within(rowOf('Sharing Partner')).getByText('Pay to agent'));
  fireEvent.change(screen.getByRole('combobox', { name: 'Settlement Type' }), { target: { value: 'CREDIT' } });
  assert.ok(within(table).getByText('Credit Partner')); assert.ok(within(table).queryByText('Sharing Partner') === null, 'only CREDIT rows');
  fireEvent.change(screen.getByRole('combobox', { name: 'Settlement Type' }), { target: { value: 'P_L' } });
  assert.ok(within(table).getByText('Sharing Partner')); assert.ok(within(table).queryByText('Credit Partner') === null, 'P&L is SHARING');
});
