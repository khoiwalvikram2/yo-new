import { useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { IconTrendingUp, IconCurrencyDollar, IconPercentage, IconArrowsExchange, IconGift, IconChartLine, IconCash, IconWallet, IconUsers } from '@tabler/icons-react'
import { usePlayerProfileStore, defaultProfileFilters } from '@/state/playerProfileStore'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { useAuthStore } from '@/shared/core/authStore'
import { hasPermissionWithNested } from '@/shared/core/nestedPermissionMapping'
import { useModuleOn } from '@/shared/core/moduleAccessStore'
import { AccountListMetric } from '@/modules/account-lists/AccountList'
import type { StatHue } from '@/ui/components/Stat'
import { DateRangeField } from '@/ui/components/DateRangeField'
import type { DateRangeApply } from '@/ui/components/DateRangePanel'
import { SegmentedControl } from '@/ui/components/SegmentedControl'
import type { ProfileKpis, ProfileWallet } from '../profileModel'
import styles from '../PlayerProfile.module.css'

interface KpiGridProps {
  playerId: string; kpis?: ProfileKpis | null; wallet?: ProfileWallet | null
  /** Before the overview answers: the same controls and cards, with placeholder figures. */
  loading?: boolean
}

type WalletTab = 'cash' | 'bonus' | 'referralBonus'

interface KpiItem {
  title: string
  value: string
  subtitle?: string
  icon: ReactNode
  /** Signs a P/L figure. */
  tone?: 'positive' | 'negative'
}

/* The periods the profile store knows by name, as the period field lists them. The field's value for "no
   date filter" is `all`; the store's (and the API's) is `all_time`. Last week, Last month and a range picked
   on the calendar are not names the store has: they arrive as a custom range of days. */
const ALL_TIME = 'all_time'
const DATE_PRESET_OPTIONS = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'all', label: 'All time' },
  { value: 'custom', label: 'Custom' },
]

/**
 * The period the profile's dated figures read (Overview, Bets History, Transactions): a preset, or two dates.
 * One period field, the one every date filter in the admin uses: quick ranges, a calendar, Apply.
 */
export function ProfilePeriod({ playerId }: { playerId: string }) {
  const profileFilters = usePlayerProfileStore((s) => (playerId ? s.profiles[playerId] : undefined))
  const setDateRange = usePlayerProfileStore((s) => s.setDateRange)
  const setCustomRange = usePlayerProfileStore((s) => s.setCustomRange)
  const { dateRange, dateFrom, dateTo } = profileFilters ?? defaultProfileFilters
  const activePreset = dateFrom && dateTo ? 'custom' : dateRange === ALL_TIME ? 'all' : dateRange
  const applyPeriod = (payload: DateRangeApply) => {
    if (payload.kind === 'custom') setCustomRange(playerId, payload.from, payload.to)
    else setDateRange(playerId, payload.preset === 'all' ? ALL_TIME : payload.preset)
  }
  return <DateRangeField label="Date range" size="sm" presets={DATE_PRESET_OPTIONS} appliedPreset={activePreset} appliedFrom={dateFrom || undefined} appliedTo={dateTo || undefined}
    onApply={applyPeriod} onReset={() => setDateRange(playerId, defaultProfileFilters.dateRange)} />
}

/** The Overview's head: which wallet and period, then that wallet's four headline figures. */
export function KpiGrid({ playerId, kpis: kpisProp, wallet, loading = false }: KpiGridProps) {
  const [chosenWallet, setWalletTab] = useState<WalletTab>('cash')
  /* A whitelabel's switched-off bonuses or referrals leave no wallet behind (owner 2026-12-10); with only cash
     left there is nothing to switch between, so the control goes. */
  const bonusesOn = useModuleOn('bonuses')
  const referralsOn = useModuleOn('referrals')
  const walletOptions = [
    { value: 'cash' as const, label: 'Cash', icon: <IconWallet size={16} /> },
    ...(bonusesOn ? [{ value: 'bonus' as const, label: 'Bonus', icon: <IconGift size={16} /> }] : []),
    ...(referralsOn ? [{ value: 'referralBonus' as const, label: 'Referral Bonus', icon: <IconUsers size={16} /> }] : []),
  ]
  const walletTab: WalletTab = walletOptions.some((option) => option.value === chosenWallet) ? chosenWallet : 'cash'
  const { formatAmount } = useCurrency()
  const permissions = useAuthStore(s => s.permissions)
  const agent = useAuthStore(s => s.agent)
  const canViewWallet = !!agent || hasPermissionWithNested(permissions, 'players.wallet', 'view')
  const canViewBonuses = !!agent || hasPermissionWithNested(permissions, 'players.bonuses', 'view')
  const mask = '••••'
  const fmt = (v: number) => canViewWallet ? formatAmount(v) : mask
  const fmtBonus = (v: number) => canViewBonuses ? formatAmount(v) : mask
  const fmtPL = (v: number, canView: boolean) => canView ? (v >= 0 ? '+' : '-') + formatAmount(Math.abs(v)) : mask
  // A balance-like figure that can go below zero: the minus before the currency, no plus.
  const fmtNet = (v: number) => canViewWallet ? (v < 0 ? '-' : '') + formatAmount(Math.abs(v)) : mask
  const toneOf = (v: number) => v > 0 ? 'positive' as const : v < 0 ? 'negative' as const : undefined

  // While loading every figure is a placeholder, so empty KPIs only lay out the cards.
  const kpis: ProfileKpis = kpisProp && typeof kpisProp === 'object' ? kpisProp : {}
  const safeNum = (n: unknown) => { const value = Number(n); return Number.isFinite(value) ? value : 0 }

  // ALL amounts come from the backend already in local currency (INR) — no conversion needed
  const totalWagered = safeNum(kpis.totalWagered ?? kpis.totalStake)
  const totalWinnings = safeNum(kpis.totalWinnings ?? kpis.totalReturn)
  const totalBets = safeNum(kpis.activeBets ?? kpis.openBetsCount) + safeNum(kpis.settledBetsCount)
  const averageBetSize = kpis.averageBetSize != null ? safeNum(kpis.averageBetSize) : totalBets > 0 ? totalWagered / totalBets : 0
  const winRate = totalWagered > 0 ? ((totalWinnings / totalWagered) * 100).toFixed(1) : '0.0'
  const depositsVolume = safeNum(kpis.depositVolume)
  const withdrawalsVolume = safeNum(kpis.withdrawalVolume)
  const netDeposits = kpis.netDeposits != null ? safeNum(kpis.netDeposits) : depositsVolume - withdrawalsVolume
  const plCash = safeNum(kpis.plByWalletType?.cash)
  const plBonus = safeNum(kpis.plByWalletType?.bonus)
  const plReferral = safeNum(kpis.plByWalletType?.referralBonus)
  const ggrCash = safeNum(kpis.ggrByWalletType?.cash)
  const ggrBonus = safeNum(kpis.ggrByWalletType?.bonus)
  const ggrReferral = safeNum(kpis.ggrByWalletType?.referralBonus)
  const bonusBalance = safeNum(wallet?.bonus)
  const referralBonusBalance = safeNum(wallet?.referralBonusBalance)
  const referralToCashTransfer = safeNum(kpis.referralToCashTransfer)
  const wageringPercent = kpis.wageringCompletionPercent != null ? Number(kpis.wageringCompletionPercent) : null

  const items: Record<WalletTab, KpiItem[]> = {
    cash: [
      { title: 'Cash P/L', value: fmtPL(plCash, canViewWallet), tone: toneOf(plCash), subtitle: `GGR ${fmtPL(ggrCash, canViewWallet)}`, icon: <IconCurrencyDollar size={18} /> },
      { title: 'Total Wagered', value: fmt(totalWagered), subtitle: `${totalBets.toLocaleString('en-IN')} bets · avg ${fmt(averageBetSize)}`, icon: <IconTrendingUp size={18} /> },
      { title: 'Win Rate', value: winRate + '%', subtitle: 'Winnings of wagered', icon: <IconPercentage size={18} /> },
      { title: 'Net Deposits', value: fmtNet(netDeposits), subtitle: `${fmt(depositsVolume)} in · ${fmt(withdrawalsVolume)} out`, icon: <IconArrowsExchange size={18} /> },
    ],
    bonus: [
      { title: 'Bonus Balance', value: fmtBonus(bonusBalance), subtitle: 'Active', icon: <IconGift size={18} /> },
      { title: 'GGR', value: fmtPL(ggrBonus, canViewBonuses), subtitle: 'Bonus (period)', icon: <IconTrendingUp size={18} /> },
      { title: 'P/L', value: fmtPL(plBonus, canViewBonuses), tone: toneOf(plBonus), subtitle: 'Bonus (period)', icon: <IconCurrencyDollar size={18} /> },
      { title: 'Wagering', value: wageringPercent != null ? `${wageringPercent}%` : 'N/A', subtitle: 'Completion', icon: <IconChartLine size={18} /> },
    ],
    referralBonus: [
      { title: 'Referral Bonus Balance', value: fmt(referralBonusBalance), subtitle: 'Active', icon: <IconGift size={18} /> },
      { title: 'GGR', value: fmtPL(ggrReferral, canViewWallet), subtitle: 'Referral (period)', icon: <IconTrendingUp size={18} /> },
      { title: 'P/L', value: fmtPL(plReferral, canViewWallet), tone: toneOf(plReferral), subtitle: 'Referral (period)', icon: <IconCurrencyDollar size={18} /> },
      { title: 'Referral to Cash', value: fmt(referralToCashTransfer), subtitle: 'Released to cash', icon: <IconCash size={18} /> },
    ],
  }
  const hues: StatHue[] = ['ind', 'blu', 'vio', 'grn']
  const value = (item: KpiItem) => <span className={clsx(styles.moneyValue, item.tone && styles[item.tone])}>{item.value}</span>
  return <div className={styles.stack}>
    <div className={styles.controls}>
      {walletOptions.length > 1 ? <SegmentedControl label="Wallet type" value={walletTab} onChange={(next) => setWalletTab(next as WalletTab)} options={walletOptions} /> : null}
      <ProfilePeriod playerId={playerId} />
    </div>
    {/* The same stats cards as every list page (AccountListMetric), four across. */}
    <div className={styles.overviewKpis} aria-busy={loading || undefined}>{items[walletTab].map((item, index) => <AccountListMetric key={item.title} label={item.title} value={value(item)} note={item.subtitle} icon={item.icon} hue={hues[index % hues.length]} loading={loading} />)}</div>
  </div>
}
