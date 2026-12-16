import type { ReactNode } from 'react';
import clsx from 'clsx';
import { Badge } from '@/ui/components/Badge';
import { StatusPill } from '@/ui/components/StatusPill';
import { sentenceCase } from '../settlement/sentenceCase';
import {
  AGENT_PERF_DOMAIN_CUTS,
  agentCut,
  agentDomainCut,
  winRateText,
  winRateTone,
  type AgentPerfColumnKey,
  type AgentPerfRow,
} from './agentPerformanceReportModel';
import styles from './AgentPerformanceReport.module.css';

/* The Agent performance table's cells, out of the page so the page stays under 500 lines. The scheme badge
   reads in sentence case (the page grammar); every other cell is as the legacy column drew it. */

/** A name in the key cell's weight over an optional caption line. */
function entityCell(name: ReactNode, caption?: ReactNode) {
  return (
    <span className={styles.entity}>
      <span className={styles.entityName}>{name}</span>
      {caption ? <span className={styles.entityCaption}>{caption}</span> : null}
    </span>
  );
}

/** One cell, as the legacy column's render drew it (amounts through the whitelabel conversion). */
export function agentPerfCell(key: AgentPerfColumnKey, row: AgentPerfRow, money: (value: number) => string): ReactNode {
  switch (key) {
    case 'agent':
      return entityCell(
        row.agentName || 'N/A',
        row.schemeType ? <Badge label={sentenceCase(row.schemeType)} /> : null,
      );
    case 'totalGGR':
      return money(row.totalGGR);
    case 'cut':
      return <span className={clsx(styles.amount, styles.gain)}>{money(agentCut(row))}</span>;
    case 'commission':
      return money(row.commissionEarned);
    case 'share':
      return money(row.shareEarned);
    case 'sportsCut':
    case 'casinoCut':
    case 'matkaCut': {
      const domain = AGENT_PERF_DOMAIN_CUTS.find((candidate) => candidate.key === key)?.domain ?? '';
      const { cut, formula } = agentDomainCut(row, domain);
      return (
        <span className={styles.domainCut}>
          <span>{money(cut)}</span>
          {formula ? <span className={styles.entityCaption}>{formula}</span> : null}
        </span>
      );
    }
    case 'playerCount':
      return row.playerCount.toLocaleString();
    case 'betCount':
      return row.betCount.toLocaleString();
    case 'player':
      return entityCell(row.playerUsername || 'N/A', <>ID: {row.playerId}</>);
    case 'totalStakes':
      return money(row.totalStakes);
    case 'totalPayouts':
      return money(row.totalPayouts);
    case 'ggr':
      return (
        <span className={clsx(styles.amount, row.grossGamingRevenue >= 0 ? styles.gain : styles.loss)}>
          {money(row.grossGamingRevenue)}
        </span>
      );
    case 'avgStake':
      return money(row.avgStake);
    case 'winRate':
      return <StatusPill tone={winRateTone(row.winRate)}>{winRateText(row.winRate)}</StatusPill>;
    default:
      return null;
  }
}
