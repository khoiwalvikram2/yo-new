import { useState } from 'react';
import { useMutation } from '@apollo/client';
import { IconUsers, IconArrowUp, IconArrowDown } from '@tabler/icons-react';
import { useCurrency } from '@/shared/core/CurrencyContext';
import { useFormatDate } from '@/shared/core/useFormatDate';
import { SETTLE_AGENT_MUTATION } from '@/lib/graphql/settlements';
import { notify } from '@/shared/services/notification';
import { Card } from '@/ui/components/Card';
import { Button } from '@/ui/components/Button';
import { Dialog } from '@/ui/components/Dialog';
import { Notice } from '@/ui/components/Notice';
import { Textarea } from '@/ui/components/Textarea';
import { StatusPill } from '@/ui/components/StatusPill';
import { DataTable, type DataTableColumn } from '@/ui/components/DataTable';
import { creditDirectionLabel, creditSettleInput, hasPendingAmount, settlementDirectionOf, useSettlementTable, type PendingSettlement, type SettlementDirection } from '../settlementModel';
import styles from '../SettlementCenter.module.css';

/**
 * CREDIT pending settlements (back in the settlement centre, owner 2026-12-13). The admin sees its root CREDIT
 * agents, a CREDIT agent its direct CREDIT sub-agents. A row is the players' whole P/L since the last settlement
 * (no share, no platform cut): positive = TO_AGENT (players won, you pay the agent), negative = FROM_AGENT (players
 * lost, the agent pays you). Settle is always the full amount of the shown window; it records the settlement, the
 * money changes hands outside the system, and no chips move (Deposit / Withdraw stays separate).
 */
interface PendingCreditSectionProps { isAgent: boolean; rows: readonly PendingSettlement[]; onSettled?: () => Promise<unknown> | void }

const playersSide = (direction: SettlementDirection) => direction === 'FROM_AGENT' ? 'players lost' : direction === 'TO_AGENT' ? 'players won' : '';
const domainLabel = (domain: string) => domain.charAt(0).toUpperCase() + domain.slice(1);
const directionOf = (row: PendingSettlement) => settlementDirectionOf(row.settlementDirection, row.pendingAmount);

export function PendingCreditSection({ isAgent, rows, onSettled }: PendingCreditSectionProps) {
  const { formatAmount, convertFromWhitelabelCurrency } = useCurrency();
  const { formatDateTime } = useFormatDate();
  const money = (amount: number) => formatAmount(convertFromWhitelabelCurrency(amount));
  const when = (date?: string | null) => date ? formatDateTime(date, 'MMM d, yyyy h:mm a') : null;
  const [expanded, setExpanded] = useState(new Set<string>());
  const [selected, setSelected] = useState<PendingSettlement | null>(null);
  const columns: DataTableColumn<PendingSettlement>[] = [
    { key: 'agent', header: 'Agent', cell: row => <div className={styles.stack}><strong>{row.agent?.username || row.agentId || 'N/A'}</strong><StatusPill tone="ok">CREDIT</StatusPill></div> },
    // Its size with who pays, in words (not colour alone), and why.
    { key: 'pendingAmount', header: 'Unsettled P/L', sort: (a, b) => Math.abs(Number(a.pendingAmount) || 0) - Math.abs(Number(b.pendingAmount) || 0), cell: row => {
      const direction = directionOf(row); const side = playersSide(direction);
      return <div className={styles.stack}><strong className={direction === 'TO_AGENT' ? styles.negative : direction === 'FROM_AGENT' ? styles.positive : undefined}>{direction === 'TO_AGENT' ? <IconArrowUp size={14} aria-hidden="true" /> : direction === 'FROM_AGENT' ? <IconArrowDown size={14} aria-hidden="true" /> : null}{money(Math.abs(Number(row.pendingAmount) || 0))}</strong><span className={styles.muted}>{creditDirectionLabel(direction)}</span>{side && <span className={styles.muted}>{side.charAt(0).toUpperCase() + side.slice(1)}</span>}</div>;
    } },
    { key: 'window', header: 'Window', cell: row => row.periodFrom || row.periodTo ? <span className={styles.muted}>{when(row.periodFrom) ?? 'Start'} – {when(row.periodTo) ?? 'now'}</span> : <span className={styles.muted}>Since last settlement</span> },
    { key: 'lastSettlementDate', header: 'Last settlement', cell: row => when(row.lastSettlementDate) ?? 'Never' },
    { key: 'actions', header: 'Actions', cell: row => <Button variant="primary" size="sm" disabled={!hasPendingAmount(row.pendingAmount)} onClick={() => setSelected(row)}>Settle</Button> },
  ];
  const table = useSettlementTable(rows, columns, 10);
  const toggle = (key: string) => setExpanded(previous => { const next = new Set(previous); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  // The whole P/L is the agent's (share 100%), so the breakdown is the players' P/L per domain only.
  const renderDomains = (row: PendingSettlement) => row.settlementBreakdownByDomain?.length
    ? <section className={styles.stack}><h3>Players' P/L by domain</h3>{row.settlementBreakdownByDomain.map(item => { const pl = Number(item.amount) || 0; return <div key={item.domain} className={styles.item}><span>{domainLabel(item.domain)}</span><strong className={pl < 0 ? styles.positive : pl > 0 ? styles.negative : undefined}>{money(pl)}</strong></div>; })}</section>
    : <span className={styles.muted}>No play in this window.</span>;
  const title = isAgent ? 'Sub-agents pending (credit)' : 'Pending credit settlements';
  return <div className={styles.stack}>
    <Card title={<span className={styles.inline}><IconUsers size={18} aria-hidden="true" />{title}</span>} sub="The players' whole P/L since the last settlement. Settling records the full amount; no chips move." body="table">
      <DataTable label="Pending credit settlements" columns={columns} {...table} rowKey={row => row.agentId} expandable={{ expanded, onToggle: toggle, render: renderDomains }} empty={isAgent ? 'No sub-agents with pending credit settlements' : 'No pending credit settlements'} />
    </Card>
    {selected && <CreditSettleDialog row={selected} money={money} when={when} onClose={() => setSelected(null)} onSettled={onSettled} />}
  </div>;
}

interface CreditSettleDialogProps { row: PendingSettlement; money: (amount: number) => string; when: (date?: string | null) => string | null; onClose: () => void; onSettled?: () => Promise<unknown> | void }
function CreditSettleDialog({ row, money, when, onClose, onSettled }: CreditSettleDialogProps) {
  const [settleAgent] = useMutation<{ settleAgent: { success: boolean; message?: string | null } }>(SETTLE_AGENT_MUTATION);
  const [notes, setNotes] = useState('');
  const [notesError, setNotesError] = useState<string | undefined>();
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const direction = directionOf(row);
  const collecting = direction === 'FROM_AGENT';
  const username = row.agent?.username || row.agentId || 'Agent';
  const confirm = async () => {
    if (busy) return;
    if (notes.trim().length < 3) { setNotesError('Notes must be at least 3 characters'); return; }
    setNotesError(undefined); setFailure(null); setBusy(true);
    try {
      const result = await settleAgent({ variables: { input: creditSettleInput(row, notes) } });
      const payload = result.data?.settleAgent;
      if (!payload?.success) { setFailure(payload?.message || 'Settlement failed'); return; }
      notify.success(payload.message || 'Settlement recorded', 'Settlement successful');
      onClose();
      await onSettled?.();
    } catch (error) {
      setFailure(error instanceof Error && error.message ? error.message : 'An error occurred while processing the settlement');
    } finally { setBusy(false); }
  };
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }} title={`Settle with ${username}`} size="md" dismissible={!busy}
    footer={<div className={styles.tools}><Button disabled={busy} onClick={onClose}>Cancel</Button><Button variant={collecting ? 'dangerSolid' : 'primary'} loading={busy} onClick={() => void confirm()}>Confirm settlement</Button></div>}>
    <div className={styles.stack}>
      <Notice title="Unsettled P/L"><strong className={collecting ? styles.positive : styles.negative}>{money(Math.abs(Number(row.pendingAmount) || 0))}</strong><span className={styles.note}>{creditDirectionLabel(direction)} · {playersSide(direction)}</span><span className={styles.note}>Window: {when(row.periodFrom) ?? 'Start'} – {when(row.periodTo) ?? 'now'}</span></Notice>
      <Notice tone="warn" title="Full settlement">This records the whole amount above as settled. The money changes hands outside the system. No chips move: use Deposit / Withdraw for chips.</Notice>
      <Textarea label="Notes" required rows={3} placeholder="Enter settlement reason/notes (required for audit trail)" maxLength={500} showCount value={notes} onChange={setNotes} error={notesError} disabled={busy} />
      {failure && <Notice tone="error" title="Settlement failed">{failure}</Notice>}
    </div>
  </Dialog>;
}
