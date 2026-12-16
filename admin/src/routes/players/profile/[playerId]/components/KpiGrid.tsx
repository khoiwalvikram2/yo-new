import { useState } from 'react'
import clsx from 'clsx'
import { IconGift, IconWallet, IconUsers } from '@tabler/icons-react'
import { usePlayerProfileStore, defaultProfileFilters } from '@/state/playerProfileStore'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { useAuthStore } from '@/shared/core/authStore'
import { hasPermissionWithNested } from '@/shared/core/nestedPermissionMapping'
import { useModuleOn } from '@/shared/core/moduleAccessStore'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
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
      { title: 'Cash P/L', value: fmtPL(plCash, canViewWallet), tone: toneOf(plCash), subtitle: `GGR ${fmtPL(ggrCash, canViewWallet)}` },
      { title: 'Total wagered', value: fmt(totalWagered), subtitle: `${totalBets.toLocaleString('en-IN')} bets · avg ${fmt(averageBetSize)}` },
      { title: 'Win rate', value: winRate + '%', subtitle: 'Winnings of wagered' },
      { title: 'Net deposits', value: fmtNet(netDeposits), subtitle: `${fmt(depositsVolume)} in · ${fmt(withdrawalsVolume)} out` },
    ],
    bonus: [
      { title: 'Bonus balance', value: fmtBonus(bonusBalance), subtitle: 'Active' },
      { title: 'GGR', value: fmtPL(ggrBonus, canViewBonuses), subtitle: 'Bonus (period)' },
      { title: 'P/L', value: fmtPL(plBonus, canViewBonuses), tone: toneOf(plBonus), subtitle: 'Bonus (period)' },
      { title: 'Wagering', value: wageringPercent != null ? `${wageringPercent}%` : 'N/A', subtitle: 'Completion' },
    ],
    referralBonus: [
      { title: 'Referral bonus balance', value: fmt(referralBonusBalance), subtitle: 'Active' },
      { title: 'GGR', value: fmtPL(ggrReferral, canViewWallet), subtitle: 'Referral (period)' },
      { title: 'P/L', value: fmtPL(plReferral, canViewWallet), tone: toneOf(plReferral), subtitle: 'Referral (period)' },
      { title: 'Referral to cash', value: fmt(referralToCashTransfer), subtitle: 'Released to cash' },
    ],
  }
  const value = (item: KpiItem) => <span className={clsx(styles.moneyValue, item.tone && styles[item.tone])}>{item.value}</span>
  return <div className={styles.stack}>
    <div className={styles.controls}>
      {walletOptions.length > 1 ? <SegmentedControl label="Wallet type" value={walletTab} onChange={(next) => setWalletTab(next as WalletTab)} options={walletOptions} /> : null}
      <ProfilePeriod playerId={playerId} />
    </div>
    {/* The wallet's four figures in one strip, as on every list page. */}
    <div aria-busy={loading || undefined}><StatStrip label={`${walletTab === 'cash' ? 'Cash' : walletTab === 'bonus' ? 'Bonus' : 'Referral bonus'} figures`}>
      {items[walletTab].map((item) => <Stat key={item.title} variant="bare" label={item.title} value={value(item)} note={item.subtitle} loading={loading} />)}
    </StatStrip></div>
  </div>
}
