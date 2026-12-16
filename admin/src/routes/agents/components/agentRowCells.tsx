import { Link } from 'react-router-dom'
import { IconArrowUp, IconArrowDown, IconMinus } from '@tabler/icons-react'
import dayjs from 'dayjs'
import { chipTone, roundChips, signedChips, unsettledPnlNote } from '@/modules/chips'
import { filterProductsOn } from '@/shared/core/moduleAccessStore'
import type { AdminModule } from '@/shared/core/adminModules'
import { Avatar } from '@/ui/components/Avatar'
import { Badge } from '@/ui/components/Badge'
import { CopyButton } from '@/ui/components/CopyButton'
import { StatusPill } from '@/ui/components/StatusPill'
import { tallyIsOn } from '../agentEditorModel'
import { hasPendingAmount, settlementDirectionOf, settlerDirectionLabel } from '../../settlement/settlementModel'
import { agentLevelNames, type AgentListRow } from './agentsSearchModel'
import styles from '../SearchPage.module.css'

interface AgentCellsOptions {
  formatAmount: (amount: number, currency?: string) => string
  /** The CREDIT chips read failed: the chips cells say so rather than a dash. */
  chipsFailed: boolean
  /** The whitelabel's switched-off products: no rate or exposure figure of theirs shows (owner 2026-12-10). */
  modulesOff: readonly AdminModule[]
}

export const agentStatusLabel = (value: string) => value === 'SUSPENDED' ? 'Suspended' : value === 'ACTIVE' ? 'Active' : 'Inactive'

/** The agents list's cells. Each holds one figure and at most one quiet line under it (the page grammar). */
export function agentRowCells({ formatAmount, chipsFailed, modulesOff }: AgentCellsOptions) {
  const exposureOn = !(modulesOff.includes('sports') && modulesOff.includes('matka'))
  const formatCurrency = (value: number | null | undefined) => value == null ? '—' : formatAmount(Number(value))
  const formatDate = (value: string | null | undefined) => value ? dayjs(value).format('MMM DD') : '—'
  const getTimeAgo = (value: string | null | undefined) => {
    if (!value) return 'Never'
    const days = dayjs().diff(dayjs(value), 'day')
    return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 7 ? `${days}d ago` : days < 30 ? `${Math.floor(days / 7)}w ago` : formatDate(value)
  }
  const trend = (direction: string | null | undefined, value: number | null | undefined) => !direction || !value ? null : <span className={direction === 'up' ? styles.positive : direction === 'down' ? styles.negative : styles.muted} aria-label={`Trend ${direction}`}>{direction === 'up' ? <IconArrowUp size={12} /> : direction === 'down' ? <IconArrowDown size={12} /> : <IconMinus size={12} />}</span>

  // Domains are plain words, never icons.
  const domainName = (domain: string) => domain.charAt(0).toUpperCase() + domain.slice(1)
  const levelName = (row: AgentListRow) => row.levelIndex ? agentLevelNames[row.levelIndex] || `Level ${row.levelIndex}` : 'Agent'
  const lastLoginLabel = (row: AgentListRow) => {
    if (!row.stats?.lastLogin) return 'Never logged in'
    const ago = getTimeAgo(row.stats.lastLogin)
    return `Last login ${ago === 'Today' || ago === 'Yesterday' ? ago.toLowerCase() : ago}`
  }
  const lastBetLabel = (row: AgentListRow) => row.stats?.daysSinceLastBet == null ? 'No bets' : row.stats.daysSinceLastBet === 0 ? 'Bet today' : `Last bet ${row.stats.daysSinceLastBet}d ago`
  const identity = (row: AgentListRow) => <div className={styles.agent}>
    <Avatar name={row.username} hue="auto" className={styles.agentAvatar} />
    <div className={styles.agentText}>
      <div className={styles.agentName}>
        <Link to={`/agents/${row.id}`} className={styles.profileLink}>{row.username || '—'}</Link>
        {row.username && <CopyButton value={row.username} label="Copy username" />}
        {tallyIsOn(row.tallyEnabled, row.tallyDomains) && <Badge label="Tally" />}
      </div>
      <div className={styles.agentSub}>
        <span>{levelName(row)}</span>
        {row.parentAgent?.username && <span>under <Link to={`/agents/${row.parentAgent.id}`} className={styles.subLink}>{row.parentAgent.username}</Link></span>}
        {row.phone && <span className={styles.phone}>{row.phone}<CopyButton value={row.phone} label="Copy phone" /></span>}
      </div>
    </div>
  </div>
  const playersCell = (row: AgentListRow) => <div className={styles.stack}>
    <strong className={styles.figure}>{row.stats?.activePlayers ?? '—'}</strong>
    {row.stats && <span className={styles.sub}>
      <span title={row.stats.lastLogin ? `Last login ${new Date(row.stats.lastLogin).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}` : undefined}>{lastLoginLabel(row)}</span>
      <span>{lastBetLabel(row)}</span>
    </span>}
  </div>
  const rates = (items: Array<{ domain: string; value: string }>) => <div className={styles.rates}>
    {items.map(item => <span key={item.domain}><span className={styles.rateDomain}>{domainName(item.domain)}</span> <span className={styles.rateValue}>{item.value}</span></span>)}
  </div>
  const sharingRatesOn = (row: AgentListRow) => (row.sharingRates ?? []).filter(rate => filterProductsOn([rate.domain], modulesOff).length > 0)
  const sharing = (row: AgentListRow) => sharingRatesOn(row).length
    ? rates(sharingRatesOn(row).map(rate => ({ domain: rate.domain, value: typeof rate.rate === 'number' ? `${rate.rate.toFixed(2)}%` : '—' })))
    : <span className={styles.subStrong}>No rates set</span>
  const flows = (row: AgentListRow) => <div className={styles.stack}>
    <span className={styles.figureLine}><span className={styles.label}>Deposits</span> <strong>{formatCurrency(row.stats?.totalDeposits)}</strong></span>
    <span className={styles.figureLine}><span className={styles.label}>Withdrawals</span> <strong>{formatCurrency(row.stats?.totalWithdrawals)}</strong></span>
  </div>
  // A CREDIT agent's chips (spec 2026-11-02 §2): its own balance over what its downline holds, and its unsettled
  // P/L (owner 2026-12-13: no credit reference) in colour: green when the upline owes it, rose when it owes.
  const chipFormat = (currency?: string | null) => (value: number) => formatAmount(roundChips(value), currency || undefined)
  const chipsUnknown = <span className={styles.subStrong}>{chipsFailed ? 'Not available' : '—'}</span>
  const chipsCell = (row: AgentListRow) => {
    const chips = row.chips
    if (!chips) return chipsUnknown
    const fmt = chipFormat(chips.currency)
    return <div className={styles.stack}>
      <strong className={styles.figure}>{fmt(chips.balance)}</strong>
      <span className={styles.sub}><span>Downline <span>{fmt(chips.downlineBalance)}</span></span></span>
    </div>
  }
  const unsettledPnlCell = (row: AgentListRow) => {
    const chips = row.chips
    if (!chips) return chipsUnknown
    const pnl = chips.unsettledPnl
    if (pnl == null) return <span className={styles.subStrong}>—</span>
    const tone = chipTone(pnl)
    return <div className={styles.stack}>
      <strong className={tone === 'gain' ? styles.gain : tone === 'loss' ? styles.loss : styles.figure}>{signedChips(pnl, chipFormat(chips.currency))}</strong>
      <span className={styles.sub}>{unsettledPnlNote(pnl)}</span>
    </div>
  }
  const performance = (row: AgentListRow) => {
    const stats = row.stats
    if (!stats) return <span className={styles.subStrong}>—</span>
    const pl = stats.profitLoss
    if (!pl && !stats.ggr && !stats.totalExposure && !stats.betCount) return <span className={styles.subStrong}>No bets yet</span>
    return <div className={styles.stack}>
      <span className={styles.figureLine}><span className={styles.label}>P/L</span> <strong className={pl == null || pl === 0 ? undefined : pl > 0 ? styles.positive : styles.negative}>{formatCurrency(pl)}</strong>{trend(stats.plTrend, pl)}</span>
      <span className={styles.sub}>
        <span>GGR <span>{formatCurrency(stats.ggr)}</span></span>
        {exposureOn && <span>Exposure <span>{formatCurrency(stats.totalExposure)}</span></span>}
        {stats.betCount != null && <span>{stats.betCount} open bet{stats.betCount === 1 ? '' : 's'}</span>}
      </span>
    </div>
  }
  // SHARING pending is signed (positive = pay the agent, negative = collect from it): its size plus who pays. CREDIT's
  // list figure is the absolute balance with no direction, so only the amount is shown.
  const pendingFact = (row: AgentListRow) => {
    const pending = row.stats?.pendingSettlement
    if (pending == null) return formatCurrency(pending)
    const label = row.schemeType === 'SHARING' && hasPendingAmount(pending) ? settlerDirectionLabel(settlementDirectionOf(null, pending)) : null
    return label ? <><span>{formatCurrency(Math.abs(pending))}</span> <span className={styles.muted}>{label}</span></> : formatCurrency(Math.abs(pending))
  }
  const pendingCell = (row: AgentListRow) => {
    const stats = row.stats
    if (!stats) return <span className={styles.subStrong}>—</span>
    const pending = stats.pendingSettlement
    const due = hasPendingAmount(pending)
    const direction = row.schemeType === 'SHARING' && due ? settlerDirectionLabel(settlementDirectionOf(null, pending)) : null
    return <div className={styles.stack}>
      {due ? <span className={styles.figureLine}><strong>{formatCurrency(Math.abs(Number(pending)))}</strong>{direction && <span className={styles.direction}>{direction}</span>}</span>
        : <span className={styles.subStrong}>Nothing pending</span>}
      <span className={styles.sub}>
        {stats.totalSettled ? <span>Settled <span>{formatCurrency(stats.totalSettled)}</span></span> : null}
        <span>{stats.lastSettlementDate ? `Last ${formatDate(stats.lastSettlementDate)}` : 'Never settled'}</span>
      </span>
    </div>
  }
  const commission = (row: AgentListRow) => <div className={styles.stack}>
    {filterProductsOn(row.allowedDomains || [], modulesOff).length
      ? rates(filterProductsOn(row.allowedDomains || [], modulesOff).map(domain => { const rate = row.commissionRates?.find(item => item.domain === domain); return { domain, value: rate ? `${rate.rate.toFixed(1)}%` : '—' } }))
      : <span className={styles.subStrong}>No domains</span>}
    <span className={styles.sub}><span>Earned <span className={styles.subFigure}>{formatCurrency(row.stats?.commissionEarned)}</span></span>{trend(row.stats?.commissionTrend, row.stats?.commissionEarned)}</span>
  </div>
  const turnoverCell = (row: AgentListRow) => <span className={styles.figure}>{formatCurrency(row.stats?.turnover)}</span>
  const statusCell = (row: AgentListRow) => <div className={styles.stack}>
    <StatusPill status={row.status}>{agentStatusLabel(row.status)}</StatusPill>
    <span className={styles.sub}>{row.createdAt ? `Joined ${dayjs(row.createdAt).format('MMM DD, YYYY')}` : 'Join date unknown'}</span>
  </div>

  return { formatCurrency, getTimeAgo, pendingFact, identity, playersCell, sharing, flows, chipsCell, unsettledPnlCell, performance, pendingCell, commission, turnoverCell, statusCell }
}
