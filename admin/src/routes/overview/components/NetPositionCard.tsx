import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@apollo/client'
import { DASHBOARD_NET_POSITION_QUERY } from '../graphql'
import { useModuleOn } from '@/shared/core/moduleAccessStore'
import type { Accent } from '@/ui/components/accent'
import { Card } from '@/ui/components/Card'
import { Dialog } from '@/ui/components/Dialog'
import { EmptyState } from '@/ui/components/EmptyState'
import { LoadingState } from '@/ui/components/LoadingState'
import { Meter } from '@/ui/components/Meter'
import { Notice } from '@/ui/components/Notice'
import { Table, TBody, TD, TH, THead, TR } from '@/ui/components/Table'
import { useWholeMoney } from './insightFormat'
import { DrillButton } from './DrilldownDialog'
import type { DrillRequest } from './drilldownContext'
import styles from './DashboardTabs.module.css'

/* The Net Position card (owner 2026-12-18): what the site has made since its start, all time, whatever the
   dashboard's period. Money in less money out and what players still hold, less agent commission, plus the
   sharing, credit and direct credit players' P/L (house view: an agent paying the house is +, the house paying
   an agent is −). Credit players' chips and bonus released are shown, muted, and not counted. The server adds
   Net (Query.dashboardNetPosition); the card prints it. Design:
   docs/superpowers/specs/2026-12-18-dashboard-net-position-design.md. */

interface NetPositionAgent {
  agentId: string
  username: string
  total: number
  pending: number
}

interface NetPosition {
  deposits: number
  withdrawals: number
  withdrawalsInProgress: number
  cashBalance: number
  referralBalance: number
  creditChips: number
  bonusReleased: number
  bonusCash: number
  bonusOtp: number
  bonusRollOver: number
  bonusOther: number
  agentCommission: number
  agentCommissionPending: number
  sharingPL: number
  sharingPending: number
  creditPL: number
  creditPending: number
  directCreditPL: number
  net: number
  commissionAgents: NetPositionAgent[]
  sharingAgents: NetPositionAgent[]
  creditAgents: NetPositionAgent[]
  leftOut: string[]
  /** Agents whose settlement read failed: their line leaves them out. */
  unreadAgents: string[]
  asOf: string
}

const CHIPS_NOTE = "Not counted in Net. These are chips, not deposited money. Credit players' wins and losses are already counted in Credit agents P/L and Direct credit players P/L."
const BONUS_NOTE = "Not counted in Net. Bonus that reached players' cash is already inside Withdrawals and Players' cash balance."
const DIRECT_CREDIT_NOTE = 'Settled outside the system'

interface AgentList {
  title: string
  description: string
  agents: NetPositionAgent[]
}

interface NpLine {
  label: string
  /** The figure as the server sends it. */
  value: number
  /** −1 for a line Net subtracts, +1 for one it adds, 0 for one shown but not counted. */
  sign: -1 | 0 | 1
  accent: Accent
  notes?: string[]
  drill?: DrillRequest
  agents?: AgentList
  total?: boolean
}

export function NetPositionCard() {
  const money = useWholeMoney()
  const agentsOn = useModuleOn('agents')
  const bonusesOn = useModuleOn('bonuses')
  const [list, setList] = useState<AgentList | null>(null)
  // Until the first answer the card holds its height; a refetch keeps the last figures.
  const { data, error } = useQuery(DASHBOARD_NET_POSITION_QUERY, {
    pollInterval: 120000,
    errorPolicy: 'all',
  })
  const np = data?.dashboardNetPosition as NetPosition | undefined

  /** A figure with its sign: "− ₹600" for a negative one. */
  const signed = (value: number) => (value < 0 ? `− ${money(-value)}` : money(value))
  const pendingNote = (pending: number) => (pending !== 0 ? [`${money(Math.abs(pending))} of this is not settled yet`] : [])

  const body = () => {
    if (!np) {
      if (error) return <Notice tone="error" title="Net Position unavailable">{error.message}</Notice>
      return <LoadingState height={560} label="Loading net position" />
    }
    // With a module off its lines leave the card while they are 0; a figure that is not 0 stays, as Net counts it.
    const agentLine = (value: number) => agentsOn || value !== 0
    const bonusParts = [
      `Cash bonus ${money(np.bonusCash)}`,
      `OTP ${money(np.bonusOtp)}`,
      `Bonus ${money(np.bonusRollOver)}`,
      ...(np.bonusOther !== 0 ? [`Other ${money(np.bonusOther)}`] : []),
    ].join(' · ')
    const lines: NpLine[] = [
      { label: 'Deposits', value: np.deposits, sign: 1, accent: 'green', drill: { kind: 'np_deposits' } },
      { label: 'Withdrawals', value: np.withdrawals, sign: -1, accent: 'rose', drill: { kind: 'np_withdrawals' } },
      { label: 'Withdrawals in progress', value: np.withdrawalsInProgress, sign: -1, accent: 'rose', drill: { kind: 'np_withdrawals_in_progress' } },
      { label: "Players' cash balance", value: np.cashBalance, sign: -1, accent: 'blue', drill: { kind: 'np_cash' } },
      { label: "Players' referral balance", value: np.referralBalance, sign: -1, accent: 'blue', drill: { kind: 'np_referral' } },
      ...(agentLine(np.creditChips) ? [{
        label: "Credit players' chips", value: np.creditChips, sign: 0 as const, accent: 'cyan' as Accent, notes: [CHIPS_NOTE],
        drill: agentsOn ? { kind: 'np_chips' } : undefined,
      }] : []),
      ...(bonusesOn || np.bonusReleased !== 0 ? [{
        label: 'Bonus released', value: np.bonusReleased, sign: 0 as const, accent: 'amber' as Accent, notes: [bonusParts, BONUS_NOTE],
        drill: bonusesOn ? { kind: 'np_bonus' } : undefined,
      }] : []),
      ...(agentLine(np.agentCommission) ? [{
        label: 'Agent commission', value: np.agentCommission, sign: -1 as const, accent: 'violet' as Accent, notes: pendingNote(np.agentCommissionPending),
        agents: { title: 'Agent commission', description: "Top-level commission agents: commission paid plus what is still to pay, all time.", agents: np.commissionAgents },
      }] : []),
      ...(agentLine(np.sharingPL) ? [{
        label: 'Sharing agents P/L', value: np.sharingPL, sign: 1 as const, accent: 'violet' as Accent, notes: pendingNote(np.sharingPending),
        agents: { title: 'Sharing agents P/L', description: 'Top-level sharing agents, all time. + the agent pays the house, − the house pays the agent.', agents: np.sharingAgents },
      }] : []),
      ...(agentLine(np.creditPL) ? [{
        label: 'Credit agents P/L', value: np.creditPL, sign: 1 as const, accent: 'violet' as Accent, notes: pendingNote(np.creditPending),
        agents: { title: 'Credit agents P/L', description: 'Top-level credit agents, all time. + the agent pays the house, − the house pays the agent.', agents: np.creditAgents },
      }] : []),
      ...(agentLine(np.directCreditPL) ? [{
        label: 'Direct credit players P/L', value: np.directCreditPL, sign: 1 as const, accent: 'cyan' as Accent, notes: [DIRECT_CREDIT_NOTE],
        drill: agentsOn ? { kind: 'np_direct_credit' } : undefined,
      }] : []),
      { label: 'Net', value: np.net, sign: 1, accent: np.net < 0 ? 'rose' : 'green', total: true },
    ]
    const max = Math.max(1, ...lines.map((l) => Math.abs(l.value)))
    return (
      <>
        {np.leftOut.length > 0 && (
          <Notice tone="warn" title="Some whitelabels are left out">
            {`${np.leftOut.join(', ')}: their figures could not be read or converted, so none of them is in this card.`}
          </Notice>
        )}
        {(np.unreadAgents ?? []).length > 0 && (
          <Notice tone="warn" title="Some agents could not be read">
            {`${np.unreadAgents.join(', ')}: their figures are not in their lines or in Net. Try again in a few minutes.`}
          </Notice>
        )}
        <dl className={styles.statement}>
          {lines.map((l) => {
            const effect = l.sign * l.value
            const tone = l.sign === 0 ? styles.lineMutedValue : effect < 0 ? styles.loss : l.total ? styles.gain : ''
            const name = l.agents
              ? <button type="button" className={styles.lineLink} aria-haspopup="dialog" onClick={() => setList(l.agents ?? null)}>{l.label}</button>
              : l.drill ? <DrillButton drill={{ title: l.label, ...l.drill }}>{l.label}</DrillButton> : l.label
            const className = [styles.line, l.total ? styles.lineTotal : '', l.sign === 0 ? styles.lineMuted : ''].filter(Boolean).join(' ')
            return (
              <div key={l.label} className={className}>
                <dt>
                  <span>{name}</span>
                  {l.notes?.map((note) => <span key={note} className={styles.lineNote}>{note}</span>)}
                </dt>
                <dd data-accent={l.accent}><Meter className={styles.lineBar} value={(Math.abs(l.value) / max) * 100} /></dd>
                <dd className={`${styles.lineValue} ${tone}`}>{l.sign === 0 ? money(l.value) : signed(effect)}</dd>
              </div>
            )
          })}
        </dl>
      </>
    )
  }

  return (
    <Card title="Net Position" sub="All time · from the site's start until now" body="flush">
      {body()}
      <Dialog open={list !== null} onOpenChange={(open) => { if (!open) setList(null) }} title={list?.title ?? ''} description={list?.description} size="lg">
        {list && (list.agents.length === 0 ? (
          <EmptyState title="No top-level agents" description="No agent of this scheme settles with the house yet." inset="none" />
        ) : (
          <Table caption={list.title} width="fill">
            <THead>
              <TR>
                <TH>Agent</TH>
                <TH align="right">Total</TH>
                <TH align="right">Not settled</TH>
              </TR>
            </THead>
            <TBody>
              {list.agents.map((a) => (
                <TR key={a.agentId}>
                  <TD emphasis="key"><Link to={`/agents/${a.agentId}`}>{a.username}</Link></TD>
                  <TD align="right">{signed(a.total)}</TD>
                  <TD align="right">{signed(a.pending)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        ))}
      </Dialog>
    </Card>
  )
}
