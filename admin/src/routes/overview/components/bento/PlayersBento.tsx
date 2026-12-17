import { useQuery } from '@apollo/client'
import { DASHBOARD_PACE_QUERY, DASHBOARD_PLAYERS_TAB_QUERY, DASHBOARD_PLAYER_RETENTION_QUERY, DASHBOARD_TIME_TAB_QUERY } from '../../graphql'
import { useDashboardStore } from '@/state/dashboardStore'
import { useAuthStore } from '@/shared/core/authStore'
import { hasPermissionWithNested } from '@/shared/core/nestedPermissionMapping'
import { useModuleOn } from '@/shared/core/moduleAccessStore'
import { LoadingState } from '@/ui/components/LoadingState'
import { Notice } from '@/ui/components/Notice'
import { isRunning } from '../../home/homeModel'
import { bucketFor, periodWords, type Pace } from '../../home/paceModel'
import { useIstNow } from '../../home/useIstNow'
import { DashboardPlayerName } from '../DashboardPlayerName'
import { DrillButton } from '../DrilldownDialog'
import type { DrillRequest } from '../drilldownContext'
import { count, periodLabel, plural, useWholeMoney } from '../insightFormat'
import { countChange, hourSpan, peaks, shareText } from './bentoModel'
import { Big, Fill, MiniHeat, RankRow, Spark, Stack, Tile, type Part, type Tone } from './parts'
import s from './bento.module.css'

/* The Players tab as Bento tiles (the owner's mockup of 2026-12-16, vers.js v3Players). Each tile reads one answer:
   the pace (active players), dashboardPlayersTab (funnel, top stakers, mix), dashboardPlayerRetention (stickiness and
   conversion) and dashboardTimeTab (when players bet). A tile whose answer is missing is left out. */

interface PlayersTabData {
  funnel: { registered: number; depositors: number; bettors30: number; bettors7: number; bettorsToday: number }
  byStatus: Array<{ key: string; players: number }>
  byType: Array<{ key: string; players: number }>
  topStakers: Array<{ userId: number; username: string; agent: string | null; bets: number; staked: number }>
}

interface Retention {
  dailyActive: number
  monthlyActive: number
  newPlayers: number
  newDepositors: number
  repeatDepositors: number
  depositors: number
  lapsing: number
}

interface TimeData {
  windowDays: number
  widened: boolean
  heatmap: Array<{ weekday: number; hour: number; bets: number }>
  hourly: Array<{ hour: number; bets: number }>
  weekdays: Array<{ weekday: number; bets: number }>
}

const STATUS: Record<string, { label: string; tone: Tone }> = {
  active: { label: 'Active', tone: 't1' },
  inactive: { label: 'Inactive', tone: 'grey' },
  suspended: { label: 'Suspended', tone: 'warn' },
}

const TYPE: Record<string, { label: string; tone: Tone }> = {
  REGULAR: { label: 'Direct players', tone: 't1' },
  COMMISSION_AGENT_PLAYER: { label: 'Commission agent players', tone: 't2' },
  SHARING_AGENT_PLAYER: { label: 'Sharing agent players', tone: 'grey' },
  WHITELABEL_CREDIT: { label: 'Whitelabel credit players', tone: 'ink' },
  AGENT_CREDIT: { label: 'Agent credit players', tone: 'faint' },
}

const DAYS = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays']
const EMPTY: { domain: string; actions: string[] }[] = []
const POLL = 120_000

export function PlayersBento() {
  const range = useDashboardStore((st) => st.filters.dateRange)
  const dateRange = { dateFrom: range.dateFrom, dateTo: range.dateTo }
  const perms = useAuthStore((st) => st.permissions) ?? EMPTY
  const can = (domain: string, action: string) => hasPermissionWithNested(perms, domain, action)
  // As the Time tab was gated, and as the API's money gate (overviewGates.revenue) for the stakes.
  const timeOk = can('reporting', 'read') || can('finance', 'read')
  const money = timeOk || can('reporting.pnl', 'view')
  const agentsOn = useModuleOn('agents')
  const opts = { variables: { dateRange }, pollInterval: POLL, errorPolicy: 'all' as const }
  const tab = useQuery(DASHBOARD_PLAYERS_TAB_QUERY, opts)
  const ret = useQuery(DASHBOARD_PLAYER_RETENTION_QUERY, opts)
  const time = useQuery(DASHBOARD_TIME_TAB_QUERY, { ...opts, skip: !timeOk })
  const bucket = bucketFor(dateRange)
  const pace = useQuery(DASHBOARD_PACE_QUERY, { ...opts, variables: { dateRange, bucket } })

  if (tab.error && !tab.data) return <Notice tone="error" title="Player analytics unavailable">{tab.error.message}</Notice>
  const d: PlayersTabData | undefined = tab.data?.dashboardPlayersTab
  if (!d) return <LoadingState height={520} label="Loading player analytics" />
  const r: Retention | undefined = ret.data?.dashboardPlayerRetention
  const retBusy = ret.loading && !r
  const t: TimeData | undefined = time.data?.dashboardTimeTab
  const p: Pace | undefined = pace.data?.dashboardPace

  const top = d.funnel.registered
  const funnel: [string, number, DrillRequest][] = [
    ['Registered', d.funnel.registered, { kind: 'players' }],
    ['Deposited', d.funnel.depositors, { kind: 'depositors' }],
    ['Bet in 30 days', d.funnel.bettors30, { kind: 'bettors', arg: 'mins:43200' }],
    ['Bet in 7 days', d.funnel.bettors7, { kind: 'bettors', arg: 'mins:10080' }],
    ['Bet today', d.funnel.bettorsToday, { kind: 'bettors', arg: 'today' }],
  ]
  const status: Part[] = d.byStatus.map((row) => ({
    label: STATUS[row.key]?.label ?? row.key, value: row.players, tone: STATUS[row.key]?.tone ?? 'faint', drill: { kind: 'players', arg: `status:${row.key}` },
  }))
  const types: Part[] = d.byType.map((row) => ({
    label: TYPE[row.key]?.label ?? row.key, value: row.players, tone: TYPE[row.key]?.tone ?? 'faint', drill: { kind: 'players', arg: `type:${row.key}` },
  }))

  return (
    <div className={s.bento}>
      {p || pace.loading ? <ActivePlayers pace={p} busy={pace.loading && !p} /> : null}

      <Tile size="w3h2" icon="funnel" label="Funnel" right={<span className={s.quiet}>Now</span>}>
        <ol className={s.funnel}>
          {funnel.map(([label, value, drill], i) => (
            <li key={label}>
              <span className={s.step}>
                <span>{label}</span>
                <b><DrillButton drill={{ title: label, ...drill }}>{count(value)}</DrillButton></b>
                <em>{i ? shareText(value, top) : ''}</em>
              </span>
              <Fill part={value} whole={top} />
            </li>
          ))}
        </ol>
      </Tile>

      {t ? <WhenTile data={t} /> : null}

      {r || retBusy ? (
        <>
          <Tile size="w3" icon="pulse" label="Stickiness" busy={retBusy} drill={{ kind: 'bettors', arg: 'today', title: 'Bet today' }}>
            {r ? <><Big value={shareText(r.dailyActive, r.monthlyActive)} sub="today ÷ 30 days" /><Fill part={r.dailyActive} whole={r.monthlyActive} /></> : null}
          </Tile>
          <Tile size="w3" icon="userPlus" label="Sign-up to deposit" busy={retBusy} drill={{ kind: 'players', arg: 'registered:period', title: 'New players' }}>
            {r ? <><Big value={shareText(r.newDepositors, r.newPlayers)} sub={`${count(r.newDepositors)} of ${count(r.newPlayers)} new`} /><Fill part={r.newDepositors} whole={r.newPlayers} /></> : null}
          </Tile>
          <Tile size="w3" icon="dep" label="Deposited twice+" busy={retBusy} drill={{ kind: 'depositors', arg: 'period', title: 'Depositors' }}>
            {r ? <><Big value={shareText(r.repeatDepositors, r.depositors)} sub={`${count(r.repeatDepositors)} of ${count(r.depositors)}`} /><Fill part={r.repeatDepositors} whole={r.depositors} /></> : null}
          </Tile>
          <Tile size="w3" icon="retention" label="Lapsing" busy={retBusy}>
            {r ? <Big value={count(r.lapsing)} sub="Bet in the month before, nothing in the last 7 days" /> : null}
          </Tile>
        </>
      ) : null}

      <TopStakers rows={d.topStakers} money={money} agentsOn={agentsOn} />

      <Tile size="w6" icon="mix" label="Player mix" right={<span className={s.quiet}>Now</span>} className={s.mix}>
        <span className={s.cap}>By status</span>
        <Stack label="Players by status" parts={status} legend />
        {agentsOn ? (
          <>
            <span className={s.cap}>How they joined</span>
            <Stack label="Players by how they joined" parts={types} legend />
          </>
        ) : null}
      </Tile>
    </div>
  )
}

/** Players who bet in the period, against the same point of the one before, with their run per hour or day. */
function ActivePlayers({ pace, busy }: { pace?: Pace; busy: boolean }) {
  const range = useDashboardStore((st) => st.filters.dateRange)
  const now = useIstNow()
  const words = periodWords(range.preset, isRunning(range, now.valueOf()), now.format('HH:mm'))
  const cur = pace?.current.totals.activePlayers ?? 0
  const change = pace ? countChange(cur, pace.previousSameTime.activePlayers) : null
  return (
    <Tile size="w3h2" icon="players" label="Active players" busy={busy} drill={{ kind: 'bettors', title: 'Active players' }}>
      {pace ? (
        <>
          <Big
            value={count(cur)}
            sub={change ? <><span className={change.up ? s.pos : s.neg}>{change.text}</span>{` ${words.vs}`}</> : `No change ${words.vs}`}
          />
          <Spark now={pace.current.points.map((pt) => pt.activePlayers)} before={pace.previous.points.map((pt) => pt.activePlayers)} />
          <span className={s.sub}>{`Players who bet, per ${pace.bucket === 'HOUR' ? 'hour' : 'day'} · dashed = before`}</span>
        </>
      ) : null}
    </Tile>
  )
}

/** The busiest hour and weekday, and bets by IST weekday × hour. */
function WhenTile({ data }: { data: TimeData }) {
  const preset = useDashboardStore((st) => st.filters.dateRange.preset)
  const peak = peaks(data.hourly, data.weekdays)
  const span = data.widened ? `Last ${data.windowDays} days` : periodLabel(preset)
  return (
    <Tile size="w6h2" icon="clock" label="When players bet" right={<span className={s.quiet}>{span}</span>}>
      <div className={s.when}>
        <div>
          <div className={s.peakLabel}>Busiest</div>
          <div className={s.peak}>{peak ? hourSpan(peak.hour) : '—'}</div>
          <span className={s.sub}>{peak ? `${DAYS[peak.weekday - 1]} · ${shareText(peak.weekdayShare, 1)} of bets` : 'No bets in this window'}</span>
        </div>
        <MiniHeat cells={data.heatmap} format={count} />
      </div>
    </Tile>
  )
}

/** The period's biggest stakers; a role without money rights sees their bet counts instead of the stakes. */
function TopStakers({ rows, money: showMoney, agentsOn }: { rows: PlayersTabData['topStakers']; money: boolean; agentsOn: boolean }) {
  const money = useWholeMoney()
  return (
    <Tile size="w6" icon="crown" label="Top stakers">
      {rows.length === 0 ? <span className={s.sub}>No bets in this period.</span> : (
        <ul className={s.rows}>
          {rows.slice(0, 4).map((row, i) => (
            <RankRow
              key={row.userId}
              rank={i + 1}
              name={<DashboardPlayerName userId={row.userId} username={row.username} linkClassName={s.link} />}
              note={agentsOn ? row.agent ?? 'Direct' : undefined}
              value={showMoney ? money(row.staked) : plural(row.bets, 'bet')}
            />
          ))}
        </ul>
      )}
    </Tile>
  )
}
