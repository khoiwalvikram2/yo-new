import { useQuery } from '@apollo/client'
import { format } from 'date-fns'
import { COMMISSION_SUMMARY_QUERY, SETTLEMENT_SUMMARY_QUERY } from '@/lib/graphql/agents'
import { CURRENT_COMMISSION_CYCLE_QUERY } from '@/lib/graphql/settlements'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { useFormatDate } from '@/shared/core/useFormatDate'
import { useProductsOn } from '@/shared/core/moduleAccessStore'
import { Stat } from '@/ui/components/Stat'
import { Card } from '@/ui/components/Card'
import { StatStrip } from '@/ui/components/StatStrip'
import { agentDirectionLabel, settlementDirectionOf } from '@/routes/settlement/settlementModel'
import styles from '../AgentHome.module.css'

interface FinancialSummaryProps {
  agentId: string
  periodFrom: string
  periodTo: string
  /** A CREDIT agent has no settlement summary since 2026-11-02: its dashboard shows its chips instead. */
  schemeType: 'COMMISSION' | 'SHARING'
}

// Commission cycles historically use the browser's calendar day, not the dashboard's IST day.
function localCalendarDay(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value
  return Number.isFinite(date.getTime()) ? format(date, 'yyyy-MM-dd') : 'Invalid Date'
}

export default function FinancialSummary({ agentId, periodFrom, periodTo, schemeType }: FinancialSummaryProps) {
  const { formatAmount, convertFromWhitelabelCurrency } = useCurrency()
  const { formatDate } = useFormatDate()
  // A whitelabel's switched-off product has no commission line (owner 2026-12-10); the totals stay the server's.
  const productsOn = useProductsOn()
  const allTimeTo = localCalendarDay(new Date())
  const { data: allTimeCommissionData } = useQuery(COMMISSION_SUMMARY_QUERY, {
    variables: { agentId, periodFrom: '2000-01-01', periodTo: allTimeTo },
    skip: schemeType !== 'COMMISSION',
    fetchPolicy: 'cache-and-network',
  })

  const { data: currentCycleData } = useQuery(CURRENT_COMMISSION_CYCLE_QUERY, {
    skip: !agentId || schemeType !== 'COMMISSION',
    fetchPolicy: 'cache-and-network',
  })
  const currentCycle = currentCycleData?.currentCommissionCycle
  const currentCycleFrom = currentCycle?.from ? localCalendarDay(currentCycle.from) : null
  const currentCycleTo = currentCycle?.to ? localCalendarDay(currentCycle.to) : null

  const { data: currentWeekCommission } = useQuery(COMMISSION_SUMMARY_QUERY, {
    variables: {
      agentId,
      periodFrom: currentCycleFrom ?? undefined,
      periodTo: currentCycleTo ?? undefined,
    },
    skip: schemeType !== 'COMMISSION' || !currentCycleFrom || !currentCycleTo,
    fetchPolicy: 'cache-and-network',
  })
  const currentWeekSummary = currentWeekCommission?.agents?.commissionSummary

  const { data: settlementData } = useQuery(SETTLEMENT_SUMMARY_QUERY, {
    variables: { agentId, periodFrom, periodTo },
    skip: schemeType !== 'SHARING',
  })

  const fmt = (n: number) => formatAmount(convertFromWhitelabelCurrency(n))
  if (schemeType === 'COMMISSION') {
    const commission = allTimeCommissionData?.agents?.commissionSummary
    const getEffective = (summary: typeof commission) => ({
      total: Number(summary?.effectiveCalculatedTotal ?? summary?.calculatedTotal ?? 0),
      sports: Number(summary?.effectiveSportsCommission ?? summary?.sportsCommission ?? 0),
      casino: Number(summary?.effectiveCasinoCommission ?? summary?.casinoCommission ?? 0),
      matka: Number(summary?.effectiveMatkaCommission ?? summary?.matkaCommission ?? 0),
    })
    const allTimeEffective = getEffective(commission)
    const currentWeekEffective = getEffective(currentWeekSummary)
    const PRODUCT_LABEL = { sports: 'Sports', casino: 'Casino', matka: 'Matka' } as const
    const breakdown = (values: ReturnType<typeof getEffective>) => productsOn.length === 0 ? null : <div className={styles.split}>
      {productsOn.map(product => <div key={product} className={styles.row}><span className={styles.muted}>{PRODUCT_LABEL[product]}</span><span>{fmt(values[product])}</span></div>)}
    </div>
    return <div className={styles.three}>
      <Card><div className={styles.stack}><Stat variant="bare" label="Total earned" value={fmt(allTimeEffective.total)} note="All commissions" />{breakdown(allTimeEffective)}</div></Card>
      <Card><div className={styles.stack}><Stat variant="bare" label="Current week" value={<span className={currentWeekEffective.total >= 0 ? styles.positive : styles.negative}>{currentWeekEffective.total >= 0 ? '+' : ''}{fmt(currentWeekEffective.total)}</span>} note="Provisional" />{breakdown(currentWeekEffective)}</div></Card>
      <Card><Stat variant="bare" label="Paid" value={fmt(commission?.paid ?? 0)} note="Completed payments" /></Card>
    </div>
  }
  const settlement = settlementData?.agents?.settlementSummary
  const netPL = settlement?.netPL || 0
  const isPositive = netPL >= 0
  // The settlement with the upline, in words: positive is TO_AGENT (this agent receives), as everywhere.
  const dueDirection = settlementDirectionOf(settlement?.settlementDirection, settlement?.settlementDue)
  return <StatStrip label="Settlement figures">
    <Stat variant="bare" label="Net P/L" value={<span className={isPositive ? styles.positive : styles.negative}>{netPL ? `${isPositive ? '+' : '-'}${fmt(Math.abs(netPL))}` : formatAmount(0)}</span>} />
    <Stat variant="bare" label="Share %" value={settlement?.sharePercentage ? `${settlement.sharePercentage.toFixed(2)}%` : '0.00%'} note="Revenue share" />
    <Stat variant="bare" label="Settlement due" value={fmt(Math.abs(settlement?.settlementDue ?? 0))} note={dueDirection === 'NONE' ? 'Nothing pending' : agentDirectionLabel(dueDirection)} />
    <Stat variant="bare" label="Last settlement" value={fmt(settlement?.lastSettlementAmount ?? 0)} note={settlement?.lastSettlementDate ? formatDate(settlement.lastSettlementDate, 'MMM dd, yyyy') : 'N/A'} />
  </StatStrip>
}

