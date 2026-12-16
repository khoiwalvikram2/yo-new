import { afterEach, beforeEach, test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { DocumentNode } from 'graphql';
import UnifiedSettlementPage from './UnifiedSettlementPage';
import { useAuthStore } from '@/shared/core/authStore';
import { pickCalendarRange } from '@/ui/testing/calendarRange';
import type { PendingSettlement } from './settlementModel';

const mock = vi.hoisted(() => ({ calls: [] as Array<{ name: string; options: Record<string, unknown> }>, pendingLoading: false, pendingCold: false, pendingError: undefined as Error | undefined, refresh: vi.fn(async () => ({})) }));
const pending: PendingSettlement[] = [{ agentId: 'sharing1', schemeType: 'SHARING', agent: { username: 'Sharing Partner', schemeType: 'SHARING' }, pendingAmount: 50, settlementType: 'P_L' }, { agentId: 'credit1', schemeType: 'CREDIT', agent: { username: 'Credit Partner', schemeType: 'CREDIT' }, pendingAmount: -20, settlementType: 'CREDIT' }, { agentId: 'commission1', schemeType: 'COMMISSION', pendingAmount: 10, settlementType: 'COMMISSION' }];
function operation(doc: DocumentNode) { const def = doc.definitions.find(item => item.kind === 'OperationDefinition'); return def?.kind === 'OperationDefinition' ? def.name?.value || '' : ''; }
vi.mock('@apollo/client', async importOriginal => ({ ...(await importOriginal<typeof import('@apollo/client')>()), useApolloClient: () => ({ refetchQueries: mock.refresh }), useQuery: (doc: DocumentNode, options: Record<string, unknown>) => {
  const name = operation(doc); mock.calls.push({ name, options }); const data = { agents: { settlementSummary: { settlementDue: 100 }, agentSettlements: [], downlineSettlementHistory: [] }, enhancedPendingSettlements: pending, subAgentsPendingSettlements: pending, allSettlementHistory: [], settlementDashboard: { pendingSharingSettlements: 50 } }; return { data: name === 'EnhancedPendingSettlements' && mock.pendingCold ? undefined : data, loading: name === 'EnhancedPendingSettlements' && mock.pendingLoading, error: name === 'EnhancedPendingSettlements' ? mock.pendingError : undefined, refetch: async () => ({ data }) };
} }));
vi.mock('./components/SettlementDashboardTab', () => ({ SettlementDashboardTab: ({ isAgent }: { isAgent: boolean }) => <h2>{isAgent ? 'Agent dashboard content' : 'Admin dashboard content'}</h2> }));
vi.mock('./components/LastSettlementCard', () => ({ LastSettlementCard: () => <h2>Last settlement content</h2> }));
vi.mock('./components/PendingSettlementsSection', () => ({ PendingSettlementsSection: ({ pendingSettlements, isAgent }: { pendingSettlements: PendingSettlement[]; isAgent: boolean }) => <h2>{isAgent ? 'Sub-agent pending content' : pendingSettlements.map(row => row.agentId).join(',')}</h2> }));
vi.mock('./components/PendingCommissionSection', () => ({ PendingCommissionSection: () => <h2>Commission pending content</h2> }));
const credit = vi.hoisted(() => ({ onSettled: undefined as undefined | (() => unknown) }));
vi.mock('./components/PendingCreditSection', () => ({ PendingCreditSection: ({ rows, isAgent, onSettled }: { rows: PendingSettlement[]; isAgent: boolean; onSettled?: () => unknown }) => { credit.onSettled = onSettled; return <h2>{(isAgent ? 'Credit sub-agents: ' : 'Credit pending: ') + rows.map(row => row.agentId).join(',')}</h2>; } }));
vi.mock('./components/SettlementHistorySection', () => ({ SettlementHistorySection: () => <h2>History content</h2> }));
vi.mock('./components/DomainBreakdownSection', () => ({ DomainBreakdownSection: () => <h2>Breakdown content</h2> }));
vi.mock('./components/PlayerContributionsSection', () => ({ PlayerContributionsSection: ({ settlement }: { settlement?: PendingSettlement }) => <h2>{settlement?.agentId || 'No selected contributions'}</h2> }));
vi.mock('./components/SubAgentContributionsSection', () => ({ SubAgentContributionsSection: () => <h2>Agent contribution content</h2> }));
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-10T08:00:00Z')); mock.calls = []; mock.pendingLoading = false; mock.pendingCold = false; mock.pendingError = undefined; mock.refresh.mockClear(); credit.onSettled = undefined; useAuthStore.setState({ user: { id: 'admin1', name: 'Admin' }, agent: undefined, roles: [], permissions: [{ domain: 'settlements.center', actions: ['view'] }] }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });
function PathProbe() { return <span>{useLocation().pathname + useLocation().search}</span>; }
function mount(tab = 'dashboard') { return render(<MemoryRouter initialEntries={[`/settlement?tab=${tab}`]}><Routes><Route path="/settlement" element={<><UnifiedSettlementPage /><PathProbe /></>} /><Route path="/commission/overview" element={<h1>Commission destination</h1>} /><Route path="/agent/credit" element={<h1>Chips destination</h1>} /></Routes></MemoryRouter>); }
function setAgent(scheme: string) { useAuthStore.setState({ user: undefined, agent: { id: 'root1', tenantId: 'wl1', username: 'Root Partner', phone: null, schemeType: scheme, allowedDomains: ['sports'], status: 'ACTIVE', parentAgentId: null, levelIndex: 1, tallyEnabled: false, tallyDomains: [], createdAt: '2026-01-01' }, roles: [], permissions: [] }); }
test('admin gets all five labelled tabs and only dashboard query enabled on initial view', async () => {
  mount('invalid'); assert.ok(await screen.findByText('Admin dashboard content')); assert.equal(screen.getAllByRole('tab').length, 5); assert.ok(screen.getByRole('tabpanel', { name: 'Dashboard' }));
  assert.equal(mock.calls.find(call => call.name === 'SettlementDashboard')?.options.skip, false); assert.equal(mock.calls.find(call => call.name === 'EnhancedPendingSettlements')?.options.skip, true);
});
test('sharing/commission pending schemes keep exact client filter and deferred pending query; CREDIT rows are only on the Credit sub-tab', async () => {
  // CREDIT is back (owner 2026-12-13) as its own sub-tab: the Sharing list still never shows a CREDIT row.
  mount('pending'); assert.ok(await screen.findByText('sharing1')); assert.equal(screen.queryByText(/credit1/), null);
  fireEvent.click(screen.getByRole('button', { name: 'Commission' })); assert.ok(await screen.findByText('Commission pending content'));
  assert.equal(mock.calls.find(call => call.name === 'EnhancedPendingSettlements')?.options.skip, false); assert.equal(mock.calls.find(call => call.name === 'SettlementDashboard')?.options.skip, true);
});
test('admin Credit sub-tab reads CREDIT pending rows and lists only them, and a settle refreshes that list', async () => {
  mount('pending'); await screen.findByText('sharing1');
  fireEvent.click(screen.getByRole('button', { name: 'Credit' }));
  assert.ok(await screen.findByText('Credit pending: credit1'));
  const last = mock.calls.filter(call => call.name === 'EnhancedPendingSettlements').at(-1)?.options;
  assert.deepEqual(last?.variables, { schemeType: 'CREDIT' }); assert.equal(last?.skip, false);
  assert.equal(typeof credit.onSettled, 'function'); await credit.onSettled?.();
});
test('whitelabel admins keep restricted tab set and hidden-tab URL redirect', async () => {
  useAuthStore.setState({ roles: ['Whitelabel Admin'] }); mount('breakdown'); assert.ok(await screen.findByText('Admin dashboard content')); assert.equal(screen.getAllByRole('tab').length, 3); assert.ok(screen.getByText('/settlement?tab=dashboard')); assert.equal(screen.queryByRole('tab', { name: 'Breakdown' }), null);
});
test('agent summary and upline/downline history retain original periods, IDs and query guards', async () => {
  setAgent('SHARING'); mount('history'); assert.ok(await screen.findByText('History content'));
  assert.deepEqual(mock.calls.find(call => call.name === 'SettlementSummary')?.options.variables, { agentId: 'root1', periodFrom: '2026-09-10', periodTo: '2026-10-10' });
  assert.deepEqual(mock.calls.find(call => call.name === 'AgentSettlements')?.options.variables, { agentId: 'root1', periodFrom: '2025-10-10', periodTo: '2026-10-10' });
  assert.equal(mock.calls.find(call => call.name === 'DownlineSettlementHistory')?.options.skip, false); assert.equal(mock.calls.find(call => call.name === 'AllSettlementHistory')?.options.skip, true);
});
test('sharing agent Request settlement updates canonical URL and enables only the existing pending query', async () => {
  setAgent('SHARING'); mount(); assert.ok(await screen.findByText('Agent dashboard content')); fireEvent.click(screen.getByRole('button', { name: 'Request settlement' })); assert.ok(await screen.findByText('Sub-agent pending content')); assert.ok(screen.getByText('/settlement?tab=pending')); assert.equal(mock.calls.filter(call => call.name === 'SubAgentsPendingSettlements').at(-1)?.options.skip, false);
});
test('a CREDIT agent opens the Settlement Center and sees only its direct CREDIT sub-agents', async () => {
  // Owner 2026-12-13: CREDIT is back. No redirect to the Chips page; Pending and History only, Pending first.
  setAgent('CREDIT'); mount(); assert.ok(await screen.findByText('Credit sub-agents: credit1'));
  assert.equal(screen.queryByRole('heading', { name: 'Chips destination' }) === null, true, 'no redirect to the Chips page');
  assert.deepEqual(screen.getAllByRole('tab').map(tab => tab.textContent), ['Pending', 'History']);
  const sub = mock.calls.filter(call => call.name === 'SubAgentsPendingSettlements').at(-1)?.options;
  assert.equal(sub?.skip, false); assert.deepEqual(sub?.variables, { schemeType: 'CREDIT' });
  // Its own SHARING-style summary, the admin lists and the admin dashboard are not read.
  for (const name of ['SettlementSummary', 'EnhancedPendingSettlements', 'SettlementDashboard', 'AllSettlementHistory']) {
    assert.ok(mock.calls.filter(call => call.name === name).every(call => call.options.skip === true), `${name} stays skipped`);
  }
  assert.equal(screen.queryByRole('button', { name: 'Request settlement' }), null);
  assert.equal(typeof credit.onSettled, 'function');
  fireEvent.click(screen.getByRole('tab', { name: 'History' })); assert.ok(await screen.findByText('History content'));
  assert.equal(mock.calls.filter(call => call.name === 'AgentSettlements').at(-1)?.options.skip, false);
  assert.equal(mock.calls.filter(call => call.name === 'DownlineSettlementHistory').at(-1)?.options.skip, false);
});
test('a CREDIT agent sent to a tab it has not (dashboard, breakdown) lands on Pending', async () => {
  setAgent('CREDIT'); mount('breakdown'); assert.ok(await screen.findByText('Credit sub-agents: credit1'));
  assert.equal(screen.queryByText('Breakdown content') === null, true, 'no Breakdown tab'); assert.equal(screen.getByRole('tab', { name: 'Pending' }).getAttribute('aria-selected'), 'true');
});
test('commission agents retain their original redirect without rendering settlement actions', async () => {
  setAgent('COMMISSION'); mount('pending'); assert.ok(await screen.findByRole('heading', { name: 'Commission destination' })); assert.equal(screen.queryByRole('button', { name: 'Request settlement' }), null);
});
test('admin contribution selection passes the real selected pending row and can be cleared', async () => {
  mount('contributions'); assert.ok(await screen.findByText('No selected contributions')); assert.equal(screen.queryByRole('option', { name: 'Credit Partner' }), null);
  fireEvent.change(screen.getByRole('combobox', { name: 'Agent' }), { target: { value: 'sharing1' } }); assert.ok(await screen.findByText('sharing1')); fireEvent.change(screen.getByRole('combobox', { name: 'Agent' }), { target: { value: '' } }); assert.ok(await screen.findByText('No selected contributions'));
});
test('admin history reads the whole 365-day window (no row cap, AGE-13) and keeps tab navigation replace behavior', async () => {
  // A cap of 100 hid every older payout in the window from the table, its search and its filters.
  mount('history'); assert.ok(await screen.findByText('History content')); assert.deepEqual(mock.calls.find(call => call.name === 'AllSettlementHistory')?.options.variables, { fromDate: '2025-10-10', toDate: '2026-10-10' }); fireEvent.click(screen.getByRole('tab', { name: 'Dashboard' })); await waitFor(() => assert.ok(screen.getByText('/settlement?tab=dashboard')));
});

test('Pending opens its controls immediately while the selected scheme is still loading', async () => {
  mount(); await screen.findByText('Admin dashboard content');
  mock.pendingLoading = true; mock.pendingCold = true;
  fireEvent.click(screen.getByRole('tab', { name: 'Pending' }));
  assert.ok(screen.getByRole('button', { name: 'Sharing' }));
  assert.ok(screen.getByRole('button', { name: 'Commission' }));
  assert.deepEqual(mock.calls.filter(call => call.name === 'EnhancedPendingSettlements').at(-1)?.options.variables, { schemeType: 'SHARING' });
  assert.ok(screen.getByRole('button', { name: 'Credit' }));
  fireEvent.click(screen.getByRole('button', { name: 'Commission' }));
  assert.equal(mock.calls.filter(call => call.name === 'EnhancedPendingSettlements').at(-1)?.options.skip, true);
  assert.ok(await screen.findByText('Commission pending content'));
});

test('cached pending rows stay visible during a background refresh', async () => {
  mount('pending'); await screen.findByText('sharing1');
  mock.pendingLoading = true;
  fireEvent.click(screen.getByRole('button', { name: 'Commission' }));
  fireEvent.click(screen.getByRole('button', { name: 'Sharing' }));
  assert.ok(await screen.findByText('sharing1'));
  assert.equal(screen.queryByText('Loading settlement data...'), null);
});

test('a failed pending request is explicit and the Commission selector remains usable', async () => {
  mock.pendingError = new Error('Pending unavailable'); mount('pending');
  assert.ok(await screen.findByText('Failed to load pending settlements'));
  fireEvent.click(screen.getByRole('button', { name: 'Commission' }));
  assert.ok(await screen.findByText('Commission pending content'));
});

test('Refresh refetches active settlement queries without reloading the application', async () => {
  mount(); await screen.findByText('Admin dashboard content');
  // Refresh is in the page's "…" menu (the toolbar's, in the shell).
  fireEvent.click(screen.getByRole('button', { name: 'More actions' })); fireEvent.click(screen.getByRole('menuitem', { name: 'Refresh' }));
  await waitFor(() => assert.equal(mock.refresh.mock.calls.length, 1));
});

/* The period field (the kit's one date filter): the same four quick ranges on every page, an inline calendar
   for any other range, nothing sent until Apply. This page names Today, Yesterday and Last month itself, so
   those chips come back as its presets and its model resolves them; the fixed clock is Saturday 10 Oct 2026. */
const quickRange = (panel: HTMLElement, name: string) => within(within(panel).getByRole('group', { name: 'Quick ranges' })).getByRole('button', { name });

test('Dashboard period stages without a request, applies real query dates, persists across tabs and resets', async () => {
  mount(); await screen.findByText('Admin dashboard content');
  const variables = () => mock.calls.filter(call => call.name === 'SettlementDashboard').at(-1)?.options.variables;
  assert.deepEqual(variables(), { fromDate: '2026-10-01', toDate: '2026-10-10' });
  fireEvent.click(screen.getByRole('button', { name: 'Activity period: 01 Oct 2026 – 10 Oct 2026, This month' }));
  const panel = await screen.findByRole('dialog', { name: 'Activity period' });
  fireEvent.click(quickRange(panel, 'Yesterday'));
  assert.equal(quickRange(panel, 'Yesterday').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(variables(), { fromDate: '2026-10-01', toDate: '2026-10-10' });
  fireEvent.click(within(panel).getByRole('button', { name: 'Apply' }));
  assert.deepEqual(variables(), { fromDate: '2026-10-09', toDate: '2026-10-09' });
  // the field states the applied days (the page no longer repeats them in a heading)
  assert.ok(screen.getByRole('button', { name: 'Activity period: 09 Oct 2026 – 09 Oct 2026, Yesterday' }));
  fireEvent.click(screen.getByRole('tab', { name: 'Pending' }));
  assert.ok(screen.queryByRole('button', { name: /Activity period:/ }) === null, 'the period field is the Dashboard tab\'s');
  assert.deepEqual(mock.calls.filter(call => call.name === 'EnhancedPendingSettlements').at(-1)?.options.variables, { schemeType: 'SHARING' });
  fireEvent.click(screen.getByRole('tab', { name: 'Dashboard' }));
  // the field states the days in force, then the name the page has for them
  const applied = await screen.findByRole('button', { name: 'Activity period: 09 Oct 2026 – 09 Oct 2026, Yesterday' });
  assert.deepEqual(variables(), { fromDate: '2026-10-09', toDate: '2026-10-09' });
  fireEvent.click(applied);
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Activity period' })).getByRole('button', { name: 'Reset' }));
  assert.deepEqual(variables(), { fromDate: '2026-10-01', toDate: '2026-10-10' });
  assert.ok(screen.getByRole('button', { name: 'Activity period: 01 Oct 2026 – 10 Oct 2026, This month' }));
});

test('Dashboard period opens staged on the range in force; a calendar range cannot be reversed and sends inclusive calendar days on Apply', async () => {
  mount(); await screen.findByText('Admin dashboard content');
  const variables = () => mock.calls.filter(call => call.name === 'SettlementDashboard').at(-1)?.options.variables;
  fireEvent.click(screen.getByRole('button', { name: 'Activity period: 01 Oct 2026 – 10 Oct 2026, This month' }));
  const panel = await screen.findByRole('dialog', { name: 'Activity period' });
  // "This month" is not one of the quick ranges, but the page gives the field its days: the panel opens with
  // that range staged and no chip pressed.
  const apply = within(panel).getByRole('button', { name: 'Apply' });
  assert.ok(within(panel).getByText('01 Oct 2026 – 10 Oct 2026'));
  assert.ok(within(panel).getByText('10 days'));
  assert.ok(within(panel).getByRole('group', { name: 'Quick ranges' }).querySelector('[aria-pressed="true"]') === null, 'no quick range is this one');
  // The typed fields that could hold an end before the start are gone. The later day is picked first here:
  // the calendar takes the earlier of the two as the start, so no reversed range reaches the query.
  pickCalendarRange(panel, '2026-10-01', '2026-09-30');
  assert.ok(within(panel).getByText('30 Sep 2026 – 01 Oct 2026'));
  assert.ok(within(panel).getByText('2 days'));
  assert.deepEqual(variables(), { fromDate: '2026-10-01', toDate: '2026-10-10' });
  assert.equal(apply.getAttribute('aria-disabled'), null);
  fireEvent.click(apply);
  assert.deepEqual(variables(), { fromDate: '2026-09-30', toDate: '2026-10-01' });
  assert.ok(screen.getByRole('button', { name: 'Activity period: 30 Sep 2026 – 01 Oct 2026, Custom' }));
  // Refresh is in the page's "…" menu (the toolbar's, in the shell).
  fireEvent.click(screen.getByRole('button', { name: 'More actions' })); fireEvent.click(screen.getByRole('menuitem', { name: 'Refresh' }));
  await waitFor(() => assert.equal(mock.refresh.mock.calls.length, 1));
  assert.deepEqual(variables(), { fromDate: '2026-09-30', toDate: '2026-10-01' });
});
