import type { ReactNode } from 'react'
import dayjs from 'dayjs'
import relativeTime from 'dayjs/plugin/relativeTime'
import { useAuthStore } from '@/shared/core/authStore'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { useFormatDate } from '@/shared/core/useFormatDate'
import { hasPermissionWithNested } from '@/shared/core/nestedPermissionMapping'
import { useModulesOff } from '@/shared/core/moduleAccessStore'
import { CopyButton } from '@/ui/components/CopyButton'
import { DescriptionList, type DescriptionListItem } from '@/ui/components/DescriptionList'
import type { Player } from '@/shared/types/player'
import { hasCashFlows, isCommissionPlayer, playerListModuleView, shouldShowColumnForModules, type SearchPlayer } from '../playersSearchModel'
import { MASK, signed, usePlayerMoney } from './playerCells'
import styles from '../PlayersSearch.module.css'
dayjs.extend(relativeTime)

const present = (value?: string | null) => Boolean(value && !['null', 'undefined'].includes(value))
const counted = (count: number | null | undefined, one: string, many: string) => `${count ?? 0} ${(count ?? 0) === 1 ? one : many}`
const trendWord = (trend?: string | null) => trend === 'up' ? 'Up' : trend === 'down' ? 'Down' : trend ? 'Neutral' : null

function copyable(value: string, label: string) {
  return <span className={styles.copyable}><span>{value}</span><CopyButton size="sm" value={value} label={label} /></span>
}

/** What the list's rows carried before they became one line each: contact, VIP tier, agent, referrer and remark,
 *  and the row's figures in full (the deposit and withdrawal counts, GGR, bets, commission, turnover, activity). */
export function PlayerDetails({ row, fresh }: { row: SearchPlayer; fresh?: Player | null }) {
  const agent = useAuthStore(s => s.agent)
  const permissions = useAuthStore(s => s.permissions)
  const canViewWallet = !!agent || hasPermissionWithNested(permissions, 'players.wallet', 'view')
  const { convertFromWhitelabelCurrency } = useCurrency()
  // A module switched off for the whitelabel takes its details with it (owner 2026-12-10).
  const modulesOff = useModulesOff()
  const modules = playerListModuleView(modulesOff)
  const agentFigures = shouldShowColumnForModules('Commission', modulesOff)
  const { formatDateTime } = useFormatDate()
  const money = usePlayerMoney(n => Number(convertFromWhitelabelCurrency(Number(n))))
  const cash = (value: number | null | undefined) => canViewWallet ? money.cash(value) : MASK
  const when = (value: string) => formatDateTime(value, 'dd MMM yyyy, hh:mm a')
  const stats = row.stats
  const type = row.playerType
  const vip = fresh?.vipTierName ?? row.vipTierName
  const parent = row.parentAgent
  const items = ([
    { key: 'username', term: 'Username', value: row.username ? copyable('@' + row.username, 'Copy username') : copyable(row.id, 'Copy player ID') },
    row.phone ? { key: 'phone', term: 'Phone', value: copyable(row.phone, 'Copy phone') } : null,
    row.email ? { key: 'email', term: 'Email', value: row.email } : null,
    present(vip) ? { key: 'vip', term: 'VIP tier', value: vip } : null,
    modules.agentInfo && parent?.id && !(agent && agent.id === row.agentId) ? { key: 'agent', term: 'Agent', value: (parent.username || parent.id.substring(0, 8)) + (agent ? '' : ' · ' + (parent.schemeType || 'SHARING').toLowerCase()) } : null,
    modules.referredBy && row.referredBy?.id ? { key: 'referrer', term: 'Referred by', value: (row.referredBy.name || row.referredBy.username || row.referredBy.id) + (row.referredBy.phone ? ' (' + row.referredBy.phone + ')' : '') } : null,
    row.remark?.trim() ? { key: 'remark', term: 'Remark', value: row.remark, note: true } : null,
  ] as (DescriptionListItem | null)[]).filter((item): item is DescriptionListItem => item !== null)
  const last = stats?.lastActivityAt ?? stats?.lastLogin
  const pair = (amount: ReactNode, extra: string | null) => !extra ? amount : amount === '—' ? extra : <>{amount} · {extra}</>
  const activity = (!stats ? [] : [
    hasCashFlows(type) ? { key: 'deposits', term: 'Deposits', value: pair(cash(stats.totalDeposits), counted(stats.depositCount, 'deposit', 'deposits') + ', ' + (stats.manualDepositCount ?? 0) + ' manual') } : null,
    hasCashFlows(type) ? { key: 'withdrawals', term: 'Withdrawals', value: pair(cash(stats.totalWithdrawals), counted(stats.withdrawalCount, 'withdrawal', 'withdrawals') + ', ' + (stats.manualWithdrawalCount ?? 0) + ' manual') } : null,
    { key: 'ggr', term: 'GGR', value: cash(stats.ggr) },
    { key: 'pl', term: 'P/L', value: canViewWallet && stats.profitLoss != null ? pair(signed(stats.profitLoss, money.cash(stats.profitLoss)), trendWord(stats.plTrend)) : cash(stats.profitLoss) },
    stats.betCount != null ? { key: 'bets', term: 'Bets', value: stats.betCount.toLocaleString() } : null,
    agentFigures && isCommissionPlayer(type) ? { key: 'commission', term: 'Commission', value: pair(cash(stats.commissionEarned), canViewWallet ? trendWord(stats.commissionTrend) : null) } : null,
    agentFigures && isCommissionPlayer(type) ? { key: 'turnover', term: 'Turnover', value: cash(stats.turnover) } : null,
    { key: 'activity', term: 'Last activity', value: last ? `${dayjs(last).fromNow()} · ${when(last)}` : 'Never' },
    stats.lastBetAt ? { key: 'bet', term: 'Last bet', value: when(stats.lastBetAt) + (stats.daysSinceLastBet != null ? ' · ' + (stats.daysSinceLastBet === 0 ? 'today' : stats.daysSinceLastBet + 'd ago') : '') } : null,
  ] as (DescriptionListItem | null)[]).filter((item): item is DescriptionListItem => item !== null)
  return <section className={styles.details} aria-label="Player details">
    <DescriptionList items={items} />
    {activity.length > 0 ? <DescriptionList items={activity} /> : null}
  </section>
}
