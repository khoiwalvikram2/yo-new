import { useQuery, gql } from '@apollo/client'
import type { ReactNode } from 'react'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { useAuthStore } from '@/shared/core/authStore'
import { hasPermissionWithNested } from '@/shared/core/nestedPermissionMapping'
import { refPnlNote } from '@/modules/chips'
import { Money } from '@/ui/components/Money'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import { MASK, signed } from './playerCells'
const PLAYER_LIST_STATS_QUERY = gql`
  query PlayerListStats($parentType: String) {
    playersListStats(parentType: $parentType) {
      totalPlayers
      activePlayers
      suspendedPlayers
      inactivePlayers
      totalBalance
      totalBonus
      totalExposure
      totalCreditLimit
    }
  }
`;

const COUNT_LABEL: Record<string, string> = { ALL: 'Total players', DIRECT: 'Direct players', SUB_AGENTS: 'Sub-agent players', CREDIT: 'Credit players', COMMISSION: 'Commission players', SHARING: 'Sharing players' }

interface Figure { label: string; value: ReactNode; note?: ReactNode }

/** The list's four figures for the view in one strip (spec 5.8): each a label, its value and one line with a number. */
export function StatsCards({ parentType = 'ALL', defer = false }: { parentType?: string; defer?: boolean }) {
  const { getCurrencySymbol, selectedCurrency } = useCurrency();
  const permissions = useAuthStore(s => s.permissions);
  const agent = useAuthStore(s => s.agent);
  const canViewWallet = !!agent || hasPermissionWithNested(permissions, 'players.wallet', 'view');
  const canViewCredit = !!agent || hasPermissionWithNested(permissions, 'players.credit', 'view');
  const { data, loading } = useQuery(PLAYER_LIST_STATS_QUERY, {
    variables: {
      parentType: parentType === 'ALL' ? undefined : parentType,
    },
    errorPolicy: 'all',
    fetchPolicy: 'cache-and-network',
    nextFetchPolicy: 'cache-first',
    skip: defer,
  });

  const s = data?.playersListStats;
  const totalPlayers = s?.totalPlayers ?? 0;
  const activePlayers = s?.activePlayers ?? 0;
  const suspendedPlayers = s?.suspendedPlayers ?? 0;
  const inactivePlayers = s?.inactivePlayers ?? 0;
  const totalBalance = s?.totalBalance ?? 0;
  const totalBonus = s?.totalBonus ?? 0;
  const totalExposure = s?.totalExposure ?? 0;
  // Credit players are on chips (spec 2026-11-02 §2): their wallets hold the chips, users.credit_limit is the
  // credit reference, and Ref P/L is what the chips are above (+) or below (−) the reference.
  const totalCreditReference = s?.totalCreditLimit ?? 0;
  const totalRefPnl = totalBalance - totalCreditReference;
  const activeRate = totalPlayers > 0 ? Math.round((activePlayers / totalPlayers) * 100) : 0;

  // Until the first answer the strip holds its height with placeholders, so the page does not jump.
  const pending = (defer || loading) && !data
  // The figures as the server sends them, in the shown currency's sign, shortened (the full value is the title).
  const money = (v: number) => <Money value={v} symbol={getCurrencySymbol()} units={(selectedCurrency ?? 'INR') === 'INR' ? 'indian' : 'western'} short />
  const count: Figure = { label: COUNT_LABEL[parentType] ?? 'Sharing players', value: totalPlayers.toLocaleString(), note: parentType === 'ALL' || parentType === 'SHARING' ? `${activePlayers} active, ${suspendedPlayers + inactivePlayers} issues` : `${activePlayers} active, ${suspendedPlayers} suspended` }
  const balance: Figure = { label: parentType === 'ALL' ? 'Total balance' : 'Balance', value: canViewWallet ? money(totalBalance) : MASK, note: canViewWallet ? <>Bonus {money(totalBonus)}</> : undefined }
  const rate: Figure = { label: 'Active rate', value: activeRate + '%', note: `${activePlayers} of ${totalPlayers}` }
  const exposure: Figure = { label: 'Exposure', value: canViewWallet ? money(totalExposure) : MASK, note: suspendedPlayers + ' at risk' }
  const attention: Figure = { label: 'Attention', value: suspendedPlayers + inactivePlayers, note: `${suspendedPlayers} suspended, ${inactivePlayers} inactive` }
  const credit: Figure[] = [count,
    { label: 'Balance', value: canViewCredit ? money(totalBalance) : MASK, note: canViewCredit ? <>Exposure {money(totalExposure)}</> : undefined },
    { label: 'Credit ref', value: canViewCredit ? money(totalCreditReference) : MASK },
    { label: 'Ref P/L', value: canViewCredit ? signed(totalRefPnl, money(totalRefPnl)) : MASK, note: canViewCredit ? refPnlNote(totalRefPnl) : undefined }]
  const figures = parentType === 'CREDIT' ? credit : [count, balance, rate, parentType === 'SHARING' || parentType === 'COMMISSION' ? attention : exposure]
  if (!['ALL', 'DIRECT', 'CREDIT', 'SHARING', 'COMMISSION', 'SUB_AGENTS'].includes(parentType)) return null
  return <StatStrip label="Players summary">
    {figures.map(figure => <Stat key={figure.label} variant="bare" label={figure.label} value={figure.value} note={figure.note} loading={pending} />)}
  </StatStrip>
}
