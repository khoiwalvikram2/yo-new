import { useQuery } from '@apollo/client'
import {
  IconActivity,
  IconArrowsExchange,
  IconBuildingBank,
  IconCoins,
  IconHourglassHigh,
  IconHourglassOff,
  IconUserPlus,
  IconUsersGroup,
  IconWallet,
} from '@tabler/icons-react'
import { DASHBOARD_OPERATIONS_QUERY } from '../graphql'
import { useDashboardStore } from '@/state/dashboardStore'
import { useModulesOff } from '@/shared/core/moduleAccessStore'
import type { AdminModule } from '@/shared/core/adminModules'
import type { Accent } from '@/ui/components/accent'
import { Notice } from '@/ui/components/Notice'
import { FigureSection as Section, type Figure } from './FigureSection'
import { count, periodLabel, plural, useWholeMoney } from './insightFormat'

/* The Overview's operations sections, the owner's list (2026-10-29), in place of Advanced Analytics.
   A B2C (cash) whitelabel gets Deposits & Withdrawals, Pending Actions, Player Activity, Registrations &
   Status and Balances & Agents; a credit (chips) whitelabel gets Chip Movements, Chip Pool, Player Activity,
   Registrations & Status and Players & Agents. One with both kinds of players gets both, with the shared two
   once. Figures come from Query.dashboardOperations; the period totals the KPI query already has (deposits,
   withdrawals, first deposits, bets, players) are read from it, not asked twice.

   Chips (spec 2026-11-02): the credit scheme moves chips by Deposit / Withdraw only, each move recorded in the
   chip ledger. The whitelabel moves chips between its pool and its root accounts (root agents and whitelabel
   credit players); agents move them to and from their own downline. A CREDIT settlement is one of these
   moves, so the section shows no separate settlement or "% of the limit" figure.

   Colour (the owner's colour pass, same day, then toned down at the owner's ask): each section's accent
   tints a glyph chip by its title, with no coloured borders. Only the headline figures take colour, on
   their colour's tint (money in green, money out rose, a waiting queue amber, the rest blue); every other
   figure stays in the ink. */

interface OverviewTotals {
  totalDeposits?: number
  totalWithdrawals?: number
  netDeposits?: number
  ftd?: number
  ftdCount?: number
  totalBets?: number
  totalPlayers?: number
}

type Operations = Record<string, number | boolean | null>

/** Money in, money out: a signed figure takes the colour of the way it went. */
const signed = (value: number): Accent => (value < 0 ? 'rose' : 'green')

export function OperationsSections({ kpis }: { kpis?: OverviewTotals }) {
  const { getDateRangeForQuery, filters } = useDashboardStore()
  const money = useWholeMoney()
  const dateRange = getDateRangeForQuery()
  const period = periodLabel(filters?.dateRange?.preset)

  /* A whitelabel's switched-off modules leave nothing here for its staff (owner 2026-12-10): no off product's
     settlement line, no chip or agent figures with agents off, no bonus figure with bonuses off. */
  const modulesOff = useModulesOff()
  const on = (module: AdminModule) => !modulesOff.includes(module)
  const agentsOn = on('agents')

  const { data, loading, error } = useQuery(DASHBOARD_OPERATIONS_QUERY, {
    variables: { dateRange },
    pollInterval: 60000,
    errorPolicy: 'all',
  })
  const ops: Operations = data?.dashboardOperations ?? {}
  // Until the first answer the sections hold their height with placeholders; a refetch keeps the last figures.
  const pending = loading && !data
  const n = (key: string) => Number(ops[key] ?? 0)
  // A queue with something in it is amber; an empty one stays in the ink.
  const waiting = (value: number): Accent | undefined => (value > 0 ? 'amber' : undefined)

  if (error && !data) {
    return <Notice tone="error" title="Operations figures unavailable">{error.message}</Notice>
  }

  // While loading, the B2C layout holds the space; a credit-only whitelabel swaps it once its figures land.
  const showB2C = pending ? true : Boolean(ops.showB2C)
  // Chips are the credit scheme's agents' business: with agents off a credit whitelabel shows no chip section.
  const showCredit = pending ? false : Boolean(ops.showCredit) && agentsOn

  const depositsTotal = Number(kpis?.totalDeposits ?? n('directDeposits') + n('manualDeposits'))
  const withdrawalsTotal = Number(kpis?.totalWithdrawals ?? n('directWithdrawals') + n('manualWithdrawals'))
  const netDeposits = Number(kpis?.netDeposits ?? depositsTotal - withdrawalsTotal)
  const chipsIn = n('chipsDepositedByWhitelabel') + n('chipsDepositedByAgents')
  const chipsOut = n('chipsWithdrawnByWhitelabel') + n('chipsWithdrawnByAgents')

  const playerActivity: Figure[] = [
    { label: 'Online now', value: count(n('onlineNow')), note: `Last ${n('onlineWindowMins') || 10} min`, accent: 'green' , drill: { kind: 'online_now' } },
    { label: 'Logged-in players', value: count(n('loggedInPlayers')), note: period , drill: { kind: 'logged_in' } },
    { label: 'Players who bet', value: count(n('playersWhoBet')), note: period , drill: { kind: 'bettors' } },
    { label: 'Players with open bet', value: count(n('playersWithOpenBet')), note: 'Now' , drill: { kind: 'open_bet_players' } },
    { label: 'Bets placed', value: count(n('betsPlaced')), note: `${period} · open bets included`, drill: { kind: 'bets' } },
  ]
  const registrations: Figure[] = [
    { label: 'Registered today', value: count(n('registeredToday')), note: 'Since midnight IST', accent: 'green' , drill: { kind: 'players', arg: 'registered:today' } },
    { label: 'Total registered', value: count(Number(kpis?.totalPlayers ?? 0)), note: 'All time' , drill: { kind: 'players' } },
    { label: 'Inactive players', value: count(n('inactivePlayers')) , drill: { kind: 'players', arg: 'status:inactive' } },
    { label: 'Suspended players', value: count(n('suspendedPlayers')) , drill: { kind: 'players', arg: 'status:suspended' } },
  ]

  const settlement: Figure[] = [
    ...(on('sports') ? [{ label: `Sports bets open > ${n('staleSportsHours') || 24}h`, value: count(n('staleSportsBets')), note: plural(n('staleSportsEvents'), 'event'), accent: waiting(n('staleSportsBets')) , drill: { kind: 'bets', arg: 'stale' } }] : []),
    ...(on('casino') ? [{ label: 'Stuck casino rounds', value: count(n('stuckCasinoRounds')), note: `Open > ${n('casinoStuckMinutes') || 30} min`, accent: waiting(n('stuckCasinoRounds')) , drill: { kind: 'bets', arg: 'stuck' } }] : []),
    ...(on('matka') ? [{ label: 'Overdue Matka bets', value: count(n('overdueMatkaBets')), note: `${plural(n('overdueMatkaMarkets'), 'market')} past their draw`, accent: waiting(n('overdueMatkaBets')) , drill: { kind: 'bets', arg: 'overdue' } }] : []),
  ]
  const balances: Figure[] = [
    { label: 'Players wallet balance', value: money(n('walletBalance')), accent: 'blue' , drill: { kind: 'wallet_balances' } },
    ...(on('bonuses') ? [{ label: 'Bonus given', value: money(n('bonusGiven')), note: period , drill: { kind: 'bonus_awards' } }] : []),
    ...(agentsOn ? [
      { label: 'Sharing agents', value: count(n('sharingAgentsActive')), note: 'Active' , drill: { kind: 'agents', arg: 'SHARING' } },
      { label: 'Commission agents', value: count(n('commissionAgentsActive')), note: 'Active' , drill: { kind: 'agents', arg: 'COMMISSION' } },
    ] : []),
  ]

  return (
    <>
      {showB2C ? (
        <>
          <Section title="Deposits & withdrawals" sub={period} icon={IconArrowsExchange} accent="green" pending={pending} figures={[
            { label: 'Manual deposit', value: money(n('manualDeposits')), note: 'Added by an admin' , drill: { kind: 'deposits', arg: 'manual' } },
            { label: 'Direct deposit', value: money(n('directDeposits')), note: 'Approved requests' , drill: { kind: 'deposits', arg: 'direct' } },
            { label: 'Total deposit', value: money(depositsTotal), accent: 'green' , drill: { kind: 'deposits' } },
            { label: 'Net deposit', value: money(netDeposits), note: 'Deposits minus withdrawals', accent: signed(netDeposits) , drill: { kind: 'net_deposits' } },
            { label: 'Manual withdrawal', value: money(n('manualWithdrawals')), note: 'Taken by an admin' , drill: { kind: 'withdrawals', arg: 'manual' } },
            { label: 'Direct withdrawal', value: money(n('directWithdrawals')), note: 'Completed requests' , drill: { kind: 'withdrawals', arg: 'direct' } },
            { label: 'Total withdrawal', value: money(withdrawalsTotal), accent: 'rose' , drill: { kind: 'withdrawals' } },
            { label: 'First-time depositors', value: count(Number(kpis?.ftdCount ?? 0)), note: `${money(Number(kpis?.ftd ?? 0))} deposited` , drill: { kind: 'first_depositors' } },
          ]} />
          <Section title="Pending actions" sub="Live" icon={IconHourglassHigh} accent="amber" pending={pending} figures={[
            { label: 'Pending deposit requests', value: count(n('pendingDepositRequests')), note: money(n('pendingDepositAmount')), accent: waiting(n('pendingDepositRequests')) , drill: { kind: 'pending_deposits' } },
            { label: 'Pending withdrawal requests', value: count(n('pendingWithdrawalRequests')), note: money(n('pendingWithdrawalAmount')), accent: waiting(n('pendingWithdrawalRequests')) , drill: { kind: 'pending_withdrawals' } },
            { label: 'Pending bank/UPI approvals', value: count(n('pendingPayoutAccounts')), note: 'Payout accounts', accent: waiting(n('pendingPayoutAccounts')) , drill: { kind: 'pending_payout_accounts' } },
          ]} />
        </>
      ) : null}
      {showCredit ? (
        <>
          <Section title="Chip movements" sub={period} icon={IconCoins} accent="cyan" pending={pending} figures={[
            { label: 'Chips deposited by whitelabel', value: money(n('chipsDepositedByWhitelabel')), note: 'From the pool to root accounts', drill: { kind: 'chip_moves', arg: 'wl_in' } },
            { label: 'Chips deposited by agents', value: money(n('chipsDepositedByAgents')), note: 'Agents to their downline', drill: { kind: 'chip_moves', arg: 'agent_in' } },
            { label: 'Total chips deposited', value: money(chipsIn), accent: 'green' , drill: { kind: 'chip_moves', arg: 'in' } },
            { label: 'Net chips', value: money(chipsIn - chipsOut), note: 'Deposited minus withdrawn', accent: signed(chipsIn - chipsOut) , drill: { kind: 'chip_moves' } },
            { label: 'Chips withdrawn by whitelabel', value: money(n('chipsWithdrawnByWhitelabel')), note: 'From root accounts to the pool', drill: { kind: 'chip_moves', arg: 'wl_out' } },
            { label: 'Chips withdrawn by agents', value: money(n('chipsWithdrawnByAgents')), note: 'From agents\' downline', drill: { kind: 'chip_moves', arg: 'agent_out' } },
            { label: 'Total chips withdrawn', value: money(chipsOut), accent: 'rose' , drill: { kind: 'chip_moves', arg: 'out' } },
            { label: 'Chips deposited to agents', value: money(n('chipsGivenToAgents')), note: 'Of the deposits, to agents', drill: { kind: 'chip_moves', arg: 'to_agents' } },
          ]} />
          <Section title="Chip pool" sub="Now" icon={IconBuildingBank} accent="blue" pending={pending} figures={[
            { label: 'Pool limit', value: money(n('creditLimit')), note: 'The whitelabel credit pool', accent: 'blue' },
            { label: 'Given out', value: money(n('creditUsed')), note: 'Deposited to root accounts' },
            { label: 'Pool available', value: money(n('creditAvailable')), note: 'Free to deposit' },
            { label: 'Chips with players', value: money(n('chipsWithPlayers')), note: 'In credit players\' wallets' , drill: { kind: 'credit_players' } },
          ]} />
        </>
      ) : null}
      {settlement.length > 0 ? (
        <Section title="Awaiting settlement" sub="Live · should have settled by now" icon={IconHourglassOff} accent="amber" pending={pending} figures={settlement} />
      ) : null}
      <Section title="Player activity" sub={`${period} · online and open bets are live`} icon={IconActivity} accent="violet" pending={pending} figures={playerActivity} />
      <Section title="Registrations & status" sub="Now" icon={IconUserPlus} accent="blue" pending={pending} figures={registrations} />
      {showB2C ? (
        <Section title={agentsOn ? 'Balances & agents' : 'Balances'} sub={on('bonuses') ? 'Now; bonus in the period' : 'Now'} icon={IconWallet} accent="cyan" pending={pending} figures={balances} />
      ) : null}
      {showCredit ? (
        <Section title="Players & agents" sub="Now" icon={IconUsersGroup} accent="violet" pending={pending} figures={[
          { label: 'Direct players', value: count(n('directPlayers')), note: 'No agent' , drill: { kind: 'players', arg: 'agent:none' } },
          { label: 'Agent players', value: count(n('agentPlayers')), note: 'Under an agent' , drill: { kind: 'players', arg: 'agent:any' } },
          { label: 'Credit agents', value: count(n('creditAgentsActive')), note: 'Active' , drill: { kind: 'agents', arg: 'CREDIT' } },
        ]} />
      ) : null}
    </>
  )
}
