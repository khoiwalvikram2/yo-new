/* Each drawer's head and its one button (mockup drawer.js BUILD: kick, title, foot): worked out from the key and the
   page's own answers, so the drawer frame stays put while its content changes. */
import { ROUTES } from '@/shared/core/constants'
import type { DashIconKey } from '@/ui/duotone/meanings'
import type { OverviewData } from '../useOverviewData'
import type { DetailKey } from './detailKeys'

export type QueueId = 'wd' | 'dep' | 'pa' | 'sp' | 'ca' | 'mt'

/** The queues behind the Needs-you-now chips: their drill-down and the page that works them. */
export const QUEUES: Record<QueueId, { title: string; go: string; to: string; kind: string; arg: string | null }> = {
  wd: { title: 'Withdrawals waiting', go: 'Open withdrawals', to: ROUTES.PAYMENTS_WITHDRAWALS, kind: 'pending_withdrawals', arg: null },
  dep: { title: 'Deposits waiting', go: 'Open deposits', to: '/payments/deposits', kind: 'pending_deposits', arg: null },
  pa: { title: 'Payout accounts to approve', go: 'Open approvals', to: ROUTES.PAYMENTS_PAYOUT_APPROVALS, kind: 'pending_payout_accounts', arg: null },
  sp: { title: 'Sports bets unsettled', go: 'Open bet list', to: '/bets?domain=SPORTS&status=open', kind: 'bets', arg: 'stale' },
  ca: { title: 'Stuck casino rounds', go: 'Open casino rounds', to: '/bets?domain=CASINO&status=open', kind: 'bets', arg: 'stuck' },
  mt: { title: 'Overdue Matka bets', go: 'Open Matka bets', to: '/bets?domain=MATKA&status=open', kind: 'bets', arg: 'overdue' },
}

export const METRIC_TITLES = { ngr: 'Net revenue (NGR)', ggr: 'GGR', turnover: 'Turnover', hold: 'Hold', bonus: 'Bonus GGR' } as const
export const PLAYER_TITLES = { active: 'Active players', new: 'New sign-ups', ftd: 'First deposits', ret: 'Returning players' } as const
export const PRODUCT_NAMES = { sports: 'Sports', casino: 'Casino', matka: 'Matka' } as const

export type DetailAction = { label: string; to: string } | { label: string; switchTo: { id: string; name: string } }

export interface DetailHead {
  kicker: string
  /** A live figure (queues, risk): the kicker gets the live dot. */
  live: boolean
  title: string
  action: DetailAction | null
}

/** The key's kind and the rest after the first colon ("event:sports:12" → ["event", "sports:12"]). */
export function splitKey(key: DetailKey): [string, string] {
  const at = key.indexOf(':')
  return [key.slice(0, at), key.slice(at + 1)]
}

const scheme = (s: string) => `${s.charAt(0)}${s.slice(1).toLowerCase()} agent`

/** When an event starts: "Starts 19:30" (or its day), else it is on now. */
function eventKicker(startsAt: string | null | undefined, now: number): string {
  const at = startsAt ? Date.parse(startsAt) : NaN
  if (!Number.isFinite(at) || at <= now) return 'Live · open bets now'
  const d = new Date(at).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })
  return at - now < 86_400_000 ? `Starts ${d.slice(-5)}` : `Starts ${d}`
}

export function detailHead(key: DetailKey, data: OverviewData, words: { cur: string; vs: string }, playerName?: string, now = Date.now()): DetailHead {
  const [kind, id] = splitKey(key)
  const period = `${words.cur} · ${words.vs}`
  switch (kind) {
    case 'queue': {
      const q = QUEUES[id as QueueId]
      return { kicker: 'Live queue · oldest first', live: true, title: q.title, action: { label: q.go, to: q.to } }
    }
    case 'metric':
      return { kicker: period, live: false, title: METRIC_TITLES[id as keyof typeof METRIC_TITLES], action: { label: 'Open P&L report', to: ROUTES.REPORTING_PNL } }
    case 'cash':
      if (id === 'net') return { kicker: period, live: false, title: 'Net deposits', action: { label: 'Open deposits', to: '/payments/deposits' } }
      return id === 'dep'
        ? { kicker: period, live: false, title: 'Deposits', action: { label: 'Open deposits', to: '/payments/deposits' } }
        : { kicker: period, live: false, title: 'Withdrawals', action: { label: 'Open withdrawals', to: ROUTES.PAYMENTS_WITHDRAWALS } }
    case 'players':
      return { kicker: period, live: false, title: PLAYER_TITLES[id as keyof typeof PLAYER_TITLES], action: { label: 'Open players', to: ROUTES.PLAYERS_SEARCH } }
    case 'risk':
      return { kicker: 'Live · open bets now', live: true, title: 'Open liability', action: { label: 'Open exposure report', to: ROUTES.REPORTING_EXPOSURE } }
    case 'event': {
      const ev = data.insights.data?.riskEvents.find((e) => e.key === id)
      return { kicker: eventKicker(ev?.startsAt, now), live: true, title: ev?.label ?? 'Event', action: { label: 'Open in exposure report', to: ROUTES.REPORTING_EXPOSURE } }
    }
    case 'product': {
      const name = PRODUCT_NAMES[id as keyof typeof PRODUCT_NAMES]
      return { kicker: period, live: false, title: name, action: { label: `Open ${name} report`, to: `/reporting/${id}` } }
    }
    case 'player':
      return { kicker: 'Player', live: false, title: playerName ?? 'Player', action: { label: 'Open player', to: ROUTES.PLAYERS_PROFILE.replace(':playerId', id) } }
    case 'agent': {
      const a = data.agents.data?.leaderboard.find((r) => r.agentId === id)
      return { kicker: a?.scheme ? scheme(a.scheme) : 'Agent', live: false, title: a?.username ?? 'Agent', action: { label: 'Open agent', to: `/agents/${id}` } }
    }
    default: {
      const w = data.whitelabels.data?.rows.find((r) => r.id === id)
      const name = w?.name ?? 'this whitelabel'
      return { kicker: w ? `Whitelabel · ${w.currency}` : 'Whitelabel', live: false, title: w?.name ?? 'Whitelabel', action: w ? { label: `Switch to ${name}`, switchTo: { id, name } } : null }
    }
  }
}

const KIND_ICON: Record<string, DashIconKey> = { players: 'players', risk: 'risk', event: 'risk', product: 'products', player: 'user', agent: 'agents', wl: 'wls' }

/** The head's icon (mockup drawer.js DICO): a queue or a figure by its own meaning, the rest by kind. */
export function detailIcon(key: DetailKey): DashIconKey {
  const [kind, id] = splitKey(key)
  if (kind === 'queue' || kind === 'metric') return id as QueueId | keyof typeof METRIC_TITLES
  if (kind === 'cash') return id === 'net' ? 'cash' : (id as 'dep' | 'wd')
  return KIND_ICON[kind]
}
