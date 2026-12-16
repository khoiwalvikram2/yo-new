import { useState } from 'react'
import clsx from 'clsx'
import { IconUsers, IconGift } from '@tabler/icons-react'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { useModuleOn } from '@/shared/core/moduleAccessStore'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import { SegmentedControl } from '@/ui/components/SegmentedControl'
import { DateRangeField } from '@/ui/components/DateRangeField'
import type { DateRangeApply } from '@/ui/components/DateRangePanel'
import type { ProfileStats } from './agentProfileModel'
import styles from './AgentProfileComponents.module.css'

/** The stats period: a preset, and the calendar dates agentDashboardStats reads (null to null is all time). */
export interface ProfileStatsPeriod { preset: string; from: string | null; to: string | null }

interface PeriodProps {
  period: ProfileStatsPeriod
  onPresetChange: (preset: string) => void
  /** Both dates set a custom range, in one call; clearing either goes back to all time. */
  onCustomRange: (from: string | null, to: string | null) => void
}

/* The periods the stats know by name, as the period field lists them. The field's value for "no date
   filter" is `all`; the stats' is `all_time`. Last week, Last month and a range picked on the calendar are
   not names the stats have: they arrive as a custom range of days. */
const ALL_TIME = 'all_time'
const STATS_PERIODS = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'all', label: 'All time' },
  { value: 'custom', label: 'Custom' },
]

/**
 * The stats period, on the period field every date filter in the admin uses: quick ranges, a calendar, Apply.
 * `period.from` / `period.to` are the days the stats read whatever the preset, so the field states them.
 * Reset goes back to Today, the period the profile opens on.
 */
export function AgentStatsPeriod({ period, onPresetChange, onCustomRange }: PeriodProps) {
  const applyPeriod = (payload: DateRangeApply) => {
    if (payload.kind === 'custom') onCustomRange(payload.from, payload.to)
    else onPresetChange(payload.preset === 'all' ? ALL_TIME : payload.preset)
  }
  return <DateRangeField label="Stats date range" size="sm" presets={STATS_PERIODS} appliedPreset={period.preset === ALL_TIME ? 'all' : period.preset}
    appliedFrom={period.from || undefined} appliedTo={period.to || undefined} showAppliedRange onApply={applyPeriod} onReset={() => onPresetChange('today')} />
}

interface AgentKpiGridProps extends PeriodProps {
  stats: ProfileStats | null | undefined
  /** Before the first answer: the same cards with placeholder figures. */
  loading?: boolean
}
type WalletTab = 'cash' | 'bonus' | 'referralBonus'
interface KpiItem { title: string; value: string; note?: string; tone?: 'positive' | 'negative' }

/** The Overview's head: which wallet and period, then four headline figures for that wallet. */
export function AgentKpiGrid({ stats, loading = false, ...period }: AgentKpiGridProps) {
  const [chosenWallet, setWalletTab] = useState<WalletTab>('cash')
  /* A whitelabel's switched-off bonuses or referrals leave no wallet behind (owner 2026-12-10); with only cash
     left there is nothing to switch between, so the control goes. */
  const bonusesOn = useModuleOn('bonuses')
  const referralsOn = useModuleOn('referrals')
  const wallets = [
    { value: 'cash' as const, label: 'Cash' },
    ...(bonusesOn ? [{ value: 'bonus' as const, label: 'Bonus', icon: <IconGift size={16} /> }] : []),
    ...(referralsOn ? [{ value: 'referralBonus' as const, label: 'Referral bonus', icon: <IconUsers size={16} /> }] : []),
  ]
  const walletTab: WalletTab = wallets.some(wallet => wallet.value === chosenWallet) ? chosenWallet : 'cash'
  const { formatAmount, convertFromWhitelabelCurrency } = useCurrency()
  const safe = (n: number) => (Number.isFinite(n) ? n : 0)
  const money = (value: number | undefined) => safe(convertFromWhitelabelCurrency(Number(value ?? 0)))
  const count = (value: number | undefined) => Number(value ?? 0).toLocaleString('en-IN')
  const fmtPl = (v: number) => (v >= 0 ? '+' : '-') + formatAmount(Math.abs(v))
  // GGR and net deposits keep their sign in front of the currency (-₹100.00), with no plus.
  const fmtGgr = (v: number) => (v < 0 ? '-' : '') + formatAmount(Math.abs(v))
  const toneOf = (v: number) => v > 0 ? 'positive' as const : v < 0 ? 'negative' as const : undefined

  const totalDeposits = money(stats?.totalDeposits)
  const totalWithdrawals = money(stats?.totalWithdrawals)
  const plCash = money(stats?.plByWalletType?.cash)
  const plBonus = money(stats?.plByWalletType?.bonus)
  const plReferral = money(stats?.plByWalletType?.referralBonus)
  const ggrCash = money(stats?.ggrByWalletType?.cash)
  const ggrBonus = money(stats?.ggrByWalletType?.bonus)
  const ggrReferral = money(stats?.ggrByWalletType?.referralBonus)
  const pending = Number(stats?.pendingDeposits ?? 0) + Number(stats?.pendingWithdrawals ?? 0)
  const players: KpiItem = { title: 'Total players', value: count(stats?.totalPlayers), note: `${count(stats?.directPlayerCount)} direct · ${count(stats?.subAgentPlayerCount)} under sub-agents` }
  const active: KpiItem = { title: 'Active players', value: count(stats?.activePlayers24h), note: `Last 24 hours · ${count(stats?.newPlayersToday)} new today` }

  const items: Record<WalletTab, KpiItem[]> = {
    cash: [
      { title: 'Cash P/L', value: fmtPl(plCash), tone: toneOf(plCash), note: `GGR ${fmtGgr(ggrCash)}` },
      { title: 'Net deposits', value: fmtGgr(totalDeposits - totalWithdrawals), note: `${formatAmount(totalDeposits)} in · ${formatAmount(totalWithdrawals)} out` },
      active,
      { title: 'Pending requests', value: count(pending), note: `${formatAmount(money(stats?.pendingDepositsAmount))} deposits · ${formatAmount(money(stats?.pendingWithdrawalsAmount))} withdrawals` },
    ],
    bonus: [
      { title: 'Bonus P/L', value: fmtPl(plBonus), tone: toneOf(plBonus), note: 'Bonus (period)' },
      { title: 'Bonus GGR', value: fmtGgr(ggrBonus), note: 'Bonus (period)' },
      players,
      active,
    ],
    referralBonus: [
      { title: 'Referral P/L', value: fmtPl(plReferral), tone: toneOf(plReferral), note: 'Referral (period)' },
      { title: 'Referral GGR', value: fmtGgr(ggrReferral), note: 'Referral (period)' },
      players,
      active,
    ],
  }
  return <div className={styles.stack}>
    <div className={styles.controls}>
      {wallets.length > 1 ? <SegmentedControl label="Wallet type" value={walletTab} onChange={(next) => setWalletTab(next as WalletTab)} options={wallets} /> : null}
      <AgentStatsPeriod {...period} />
    </div>
    {/* One strip of four (the page grammar), the same figures the cards showed. */}
    <StatStrip label="Agent figures">
      {items[walletTab].map((item) => <Stat key={item.title} variant="bare" label={item.title} value={<span className={clsx(item.tone && styles[item.tone])}>{item.value}</span>} note={item.note} loading={loading} />)}
    </StatStrip>
  </div>
}
