import { useCurrency } from '@/shared/core/CurrencyContext'
import { useFormatDate } from '@/shared/core/useFormatDate'
import { useBreakpoint } from '@/shared/hooks/useBreakpoint'
import { useProductsOn } from '@/shared/core/moduleAccessStore'
import { Button } from '@/ui/components/Button'
import { Card } from '@/ui/components/Card'
import { DataTable } from '@/ui/components/DataTable'
import { DescriptionList } from '@/ui/components/DescriptionList'
import { EmptyState } from '@/ui/components/EmptyState'
import { LoadingState } from '@/ui/components/LoadingState'
import { StatusPill } from '@/ui/components/StatusPill'
import { chipTone, refPnlNote, signedChips, useChipFormat, type ChipAccount } from '@/modules/chips'
import { AgentKpiGrid, type ProfileStatsPeriod } from './AgentKpiGrid'
import { profileLevelNames, profileSchemeLabels, profileSchemeNotes, type ProfileAgent, type ProfileStats } from './agentProfileModel'
import { tallyIsOn } from '@/routes/agents/agentEditorModel'
import styles from './AgentProfileComponents.module.css'

interface OverviewTabProps {
  agent: ProfileAgent
  stats: ProfileStats | null | undefined
  statsLoading: boolean
  /** The stats request failed: the page shows its retry; the Overview keeps the agent's own facts. */
  statsFailed?: boolean
  period: ProfileStatsPeriod
  onPresetChange: (preset: string) => void
  onCustomRange: (from: string | null, to: string | null) => void
  onRetryStats: () => void
  onTabChange: (tab: string) => void
  hasSubAgents: boolean
  /** A CREDIT agent's chips account, for its Chips card. */
  chipAccount?: ChipAccount | null
  chipLoading?: boolean
}

type Product = 'sports' | 'casino' | 'matka'
interface ProductRow { product: Product; label: string; allowed: boolean; ggr: number; pl: number; rate: number | null }
const domainName = (domain: string) => domain.charAt(0).toUpperCase() + domain.slice(1)
// Placeholders hold each card's height until the stats answer, so the page does not jump.
const CARD_HEIGHT = 200

/**
 * The Overview (2026-10-28 redesign, the approved agent-profile mockup): the period's figures on the left
 * (headline KPIs, each product, downline money), the agent's setup and network on the right. Everything comes
 * from the profile and dashboard-stats queries: no other tab's data loads here.
 */
export function OverviewTab({ agent, stats, statsLoading, statsFailed, period, onPresetChange, onCustomRange, onRetryStats, onTabChange, hasSubAgents, chipAccount = null, chipLoading = false }: OverviewTabProps) {
  const { formatAmount, convertFromWhitelabelCurrency } = useCurrency()
  const { formatDateTime } = useFormatDate()
  const formatChips = useChipFormat(chipAccount?.currency)
  const pending = statsLoading && !stats
  // On a phone the products table keeps the two money columns; the rates have their own card.
  const { isMobile } = useBreakpoint()
  /* A whitelabel's switched-off product has no row (owner 2026-12-10); the page passes the agent without its
     domains and rates. The totals stay every product's, as the server sent them. */
  const productsOn = useProductsOn()
  const safe = (n: number) => (Number.isFinite(n) ? n : 0)
  const money = (value: number | undefined) => safe(convertFromWhitelabelCurrency(Number(value ?? 0)))
  const count = (value: number | undefined) => Number(value ?? 0).toLocaleString('en-IN')
  const signed = (v: number) => (v > 0 ? '+' : v < 0 ? '-' : '') + formatAmount(Math.abs(v))
  const tone = (v: number) => v > 0 ? styles.positive : v < 0 ? styles.negative : undefined
  const link = (label: string, tab: string) => <Button variant="link" size="sm" onClick={() => onTabChange(tab)}>{label}</Button>

  const isCommission = agent.schemeType === 'COMMISSION'
  const isCredit = agent.schemeType === 'CREDIT'
  const domains = agent.allowedDomains ?? []
  const rates = isCommission ? agent.commissionRates : agent.sharingRates
  const rateOf = (domain: string) => { const rate = rates?.find(item => item.domain === domain)?.rate; return typeof rate === 'number' ? rate : null }
  const showRates = domains.length > 0 && Boolean(rates?.length)

  const rowOf = (product: Product): ProductRow => ({
    product, label: domainName(product), allowed: domains.includes(product),
    ggr: money(stats?.[`${product}Ggr`]), pl: money(stats?.[`${product}Pl`]), rate: rateOf(product),
  })
  const allRows = (['sports', 'casino', 'matka'] as const).map(rowOf)
  const rows = allRows.filter(row => productsOn.includes(row.product))
  const totalGgr = allRows.reduce((sum, row) => sum + row.ggr, 0)
  const totalPl = allRows.reduce((sum, row) => sum + row.pl, 0)

  const head = !stats && !statsLoading
    ? statsFailed ? null : <EmptyState title="No stats available" description="Check the date range or try again." action={<Button size="sm" onClick={onRetryStats}>Retry stats</Button>} />
    : <AgentKpiGrid stats={stats} loading={pending} period={period} onPresetChange={onPresetChange} onCustomRange={onCustomRange} />

  const products = <Card title="Performance by product" sub="GGR and players' P/L in the period" body="table">
    {pending ? <LoadingState height={CARD_HEIGHT} label="Loading product figures" /> : rows.length === 0 ? <EmptyState title="No products are on" description="Sports, casino and matka are switched off for this site." /> : <DataTable<ProductRow> label="Performance by product" rows={rows} rowKey={row => row.product} pagination={false} density={isMobile ? 'compact' : undefined} width={isMobile ? 'fill' : undefined} columns={[
      { key: 'product', header: 'Product', cell: row => <span className={styles.inlineValue}><strong>{row.label}</strong>{row.allowed ? null : <StatusPill tone="muted">Off</StatusPill>}</span>, footer: <strong>Total</strong> },
      { key: 'ggr', header: 'GGR', align: 'right', cell: row => signed(row.ggr), footer: signed(totalGgr) },
      { key: 'pl', header: "Players' P/L", align: 'right', cell: row => <span className={tone(row.pl)}>{signed(row.pl)}</span>, footer: <span className={tone(totalPl)}>{signed(totalPl)}</span> },
      ...(showRates ? [{ key: 'rate', header: isCommission ? 'Commission rate' : 'Sharing rate', align: 'right' as const, hidden: isMobile, cell: (row: ProductRow) => row.allowed && row.rate != null ? `${row.rate.toFixed(2)}%` : '—' }] : []),
    ]} />}
  </Card>

  const flow: Array<{ label: string; value: number; note: string }> = [
    { label: 'Deposits', value: money(stats?.totalDeposits), note: 'All players' },
    { label: 'Withdrawals', value: money(stats?.totalWithdrawals), note: 'All players' },
    { label: 'Direct deposits', value: money(stats?.directDeposits), note: "This agent's own players" },
    { label: 'Direct withdrawals', value: money(stats?.directWithdrawals), note: "This agent's own players" },
    { label: 'Manual deposits', value: money(stats?.manualDeposits), note: 'Added by an operator' },
    { label: 'Manual withdrawals', value: money(stats?.manualWithdrawals), note: 'Taken by an operator' },
  ]
  const downline = <Card title="Downline money" sub="Money in and out of the agent's players in the period" body="flush">
    {pending ? <LoadingState height={150} label="Loading downline money" /> : <dl className={styles.figureGrid}>{flow.map(item => <div key={item.label} className={styles.figureCell}>
      <dt className={styles.stripLabel}>{item.label}</dt>
      <dd className={styles.figureValue}>{formatAmount(item.value)}</dd>
      <dd className={styles.stripNote}>{item.note}</dd>
    </div>)}</dl>}
  </Card>

  const details = <Card title="Agent details">
    <DescriptionList items={[
      { term: 'Scheme', value: <span className={styles.rowDetails}><StatusPill tone="info">{profileSchemeLabels[agent.schemeType] || 'Unknown'}</StatusPill><span className={styles.muted}>{profileSchemeNotes[agent.schemeType] || ''}</span></span> },
      { term: 'Level', value: agent.levelIndex ? `L${agent.levelIndex} · ${profileLevelNames[agent.levelIndex] || `Level ${agent.levelIndex}`}` : 'No level assigned' },
      { term: 'Position', value: agent.parentAgentId ? 'Under a parent agent' : 'Top level' },
      { term: 'Domains', value: domains.length ? <span className={styles.pills}>{domains.map(domain => <StatusPill key={domain} tone="ok">{domainName(domain)}</StatusPill>)}</span> : 'None' },
      { term: 'Tally', value: tallyIsOn(agent.tallyEnabled, agent.tallyDomains) ? `On · ${(agent.tallyDomains ?? []).map(domainName).join(', ')}` : 'Off' },
      { term: 'Created', value: agent.createdAt ? formatDateTime(agent.createdAt, "MMM d, yyyy 'at' HH:mm") : '—' },
      { term: 'Agent ID', value: <span className={styles.mono}>{agent.id}</span> },
      { term: 'Tenant', value: agent.tenantId || '—' },
    ]} />
  </Card>

  const rateCard = showRates ? <Card title={isCommission ? 'Commission rates' : 'Sharing rates'} body="flush" tools={isCommission ? link('Commission', 'commission') : !isCredit ? link('Sharing', 'sharing') : null}>
    <div className={styles.rateTiles}>{domains.map(domain => { const rate = rateOf(domain); return <div key={domain} className={styles.figureCell}>
      <span className={styles.stripLabel}>{domainName(domain)}</span>
      <strong className={styles.figureValue}>{rate != null ? `${rate.toFixed(2)}%` : '—'}</strong>
    </div> })}</div>
  </Card> : null

  // A CREDIT agent's chips (spec 2026-11-02 §2): its own balance, what its downline holds and has in open bets,
  // its credit reference and the Ref P/L between them. Read now, not for the period.
  const refTone = chipAccount ? chipTone(chipAccount.refPnl) : undefined
  const chipsCard = isCredit ? <Card title="Chips" sub="Now" tools={link('Chips', 'chips')}>
    {chipLoading && !chipAccount ? <LoadingState height={150} label="Loading chips" /> : chipAccount ? <DescriptionList items={[
      { term: 'Balance', value: formatChips(chipAccount.balance) },
      { term: 'Downline balance', value: formatChips(chipAccount.downlineBalance) },
      { term: 'Exposure', value: formatChips(chipAccount.exposure) },
      { term: 'Credit reference', value: formatChips(chipAccount.creditReference) },
      { term: 'Ref P/L', value: <span className={styles.rowDetails}><strong className={refTone ? styles[refTone] : undefined}>{signedChips(chipAccount.refPnl, formatChips)}</strong><span className={styles.muted}>{refPnlNote(chipAccount.refPnl)}</span></span> },
    ]} /> : <p className={styles.muted}>Chip figures are not available.</p>}
  </Card> : null

  // A CREDIT agent's downline money is in its Chips card, as chips (sub-agents' and players').
  const network = <Card title="Network" tools={<span className={styles.inlineValue}>{link('Players', 'players')}{hasSubAgents ? link('Sub-Agents', 'sub-agents') : null}</span>}>
    {pending ? <LoadingState height={CARD_HEIGHT} label="Loading network" /> : <DescriptionList items={[
      { term: 'Players', value: stats ? count(stats.totalPlayers) : '—' },
      { term: 'Direct', value: stats ? count(stats.directPlayerCount) : '—' },
      { term: 'Under sub-agents', value: stats ? count(stats.subAgentPlayerCount) : '—' },
      { term: 'Active (24h)', value: stats ? count(stats.activePlayers24h) : '—' },
      { term: 'New today', value: stats ? count(stats.newPlayersToday) : '—' },
      { term: 'Sub-agents', value: stats ? count(stats.totalSubAgents) : '—' },
    ]} />}
  </Card>

  return <div className={styles.overview}>
    <div className={styles.overviewMain}>
      {head}
      {stats || pending ? <>{products}{downline}</> : null}
    </div>
    <aside className={styles.overviewSide} aria-label="Agent details">
      {details}
      {rateCard}
      {chipsCard}
      {network}
    </aside>
  </div>
}
