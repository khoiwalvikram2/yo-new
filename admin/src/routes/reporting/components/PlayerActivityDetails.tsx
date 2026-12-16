import type { RefObject } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { DescriptionList, DescriptionListSection } from '@/ui/components/DescriptionList';
import { Drawer } from '@/ui/components/Drawer';
import { StatusPill } from '@/ui/components/StatusPill';
import { formatBettingFrequency, formatWinRate, type PlayerActivityRow } from '../playerActivityReportModel';
import styles from '../PlayerActivityReportPage.module.css';

/* The Player Activity row's details drawer: the figures the table leaves out (owner, 2026-12-16), in the
   cell copy and colours the table used for them. */

type Money = (value: number) => string;

/* Money in (deposits) reads green and money out (withdrawals) red, as on the Nth D/W report; a zero
   reads muted, so the rows that did move money stand out. The count in brackets stays the grey caption. */
export function AmountWithCount({ amount, count, flow, money }: { amount: number; count: number; flow: 'in' | 'out'; money: Money }) {
  return (
    <span className={clsx(styles.amount, amount > 0 ? (flow === 'in' ? styles.moneyIn : styles.moneyOut) : styles.zero)}>
      {money(amount)}
      <span className={styles.count}>({count})</span>
    </span>
  );
}

const dash = <span className={styles.dim}>—</span>;

interface PlayerActivityDrawerProps {
  row: PlayerActivityRow | null;
  open: boolean;
  onClose: () => void;
  money: Money;
  restoreFocusTo?: RefObject<HTMLElement | null>;
}

export function PlayerActivityDrawer({ row, open, onClose, money, restoreFocusTo }: PlayerActivityDrawerProps) {
  return (
    <Drawer
      title={row?.playerUsername ?? ''}
      size="md"
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      restoreFocusTo={restoreFocusTo}
    >
      {row ? (
        <div className={styles.drawerBody}>
          <DescriptionListSection title="Player">
            <DescriptionList
              items={[
                { key: 'name', term: 'Name', value: row.name || dash },
                { key: 'email', term: 'Email', value: row.email || dash },
                {
                  key: 'phone',
                  term: 'Phone',
                  value: row.phone ? (
                    <Link to={`/players/profile/${row.playerId}`} className={styles.playerLink}>
                      {row.phone}
                    </Link>
                  ) : dash,
                },
                {
                  key: 'agent',
                  term: 'Direct agent',
                  value: row.directAgentName ? <span className={styles.agent}>{row.directAgentName}</span> : dash,
                },
              ]}
            />
          </DescriptionListSection>
          <DescriptionListSection title="Deposits and withdrawals">
            <DescriptionList
              items={[
                { key: 'dAll', term: 'Deposits (all time)', value: <AmountWithCount amount={row.totalDepositAmount} count={row.totalDepositCount} flow="in" money={money} /> },
                { key: 'dRange', term: 'Deposits (period)', value: <AmountWithCount amount={row.rangeDepositAmount} count={row.rangeDepositCount} flow="in" money={money} /> },
                { key: 'wAll', term: 'Withdrawals (all time)', value: <AmountWithCount amount={row.totalWithdrawalAmount} count={row.totalWithdrawalCount} flow="out" money={money} /> },
                { key: 'wRange', term: 'Withdrawals (period)', value: <AmountWithCount amount={row.rangeWithdrawalAmount} count={row.rangeWithdrawalCount} flow="out" money={money} /> },
              ]}
            />
          </DescriptionListSection>
          <DescriptionListSection title="Betting">
            <DescriptionList
              items={[
                { key: 'freq', term: 'Betting frequency', value: <span className={styles.soft}>{formatBettingFrequency(row.bettingFrequency)}</span> },
                {
                  key: 'payouts',
                  term: 'Total payouts',
                  value: <span className={row.totalPayouts > 0 ? styles.payout : styles.zero}>{money(row.totalPayouts)}</span>,
                },
                { key: 'avg', term: 'Avg stake', value: <span className={styles.soft}>{money(row.avgStake)}</span> },
                {
                  key: 'win',
                  term: 'Win rate',
                  // the figure with a short bar (full at 100%)
                  value: (
                    <span className={styles.rate}>
                      <span className={styles.rateBar} aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, Number(row.winRate) * 100))}%` }} /></span>
                      {formatWinRate(row.winRate)}
                    </span>
                  ),
                },
                { key: 'days', term: 'Period days', value: <span className={styles.soft}>{row.activeDays.toLocaleString()}</span> },
                {
                  key: 'inPeriod',
                  term: 'Bets in period',
                  value: row.lastBetInPeriod ? <StatusPill tone="ok">Yes</StatusPill> : <StatusPill tone="neutral">No</StatusPill>,
                },
              ]}
            />
          </DescriptionListSection>
        </div>
      ) : null}
    </Drawer>
  );
}
