import { useQuery } from '@apollo/client'
import { DASHBOARD_PACE_QUERY, DASHBOARD_PLAYERS_TAB_QUERY, DASHBOARD_PLAYER_RETENTION_QUERY, DASHBOARD_TIME_TAB_QUERY } from '../../graphql'
import { useDashboardStore } from '@/state/dashboardStore'
import { useAuthStore } from '@/shared/core/authStore'
import { hasPermissionWithNested } from '@/shared/core/nestedPermissionMapping'
import { useModuleOn } from '@/shared/core/moduleAccessStore'
import { LoadingState } from '@/ui/components/LoadingState'
import { Notice } from '@/ui/components/Notice'
import { LineChart } from '@/ui/charts/LineChart'
import { Donut, type DonutPart } from '@/ui/charts/Donut'
import { Legend, sparse, useSlots } from '../../home/blocks/parts'
import { isRunning, yTicks } from '../../home/homeModel'
import { bucketFor, periodWords, quiet, type Pace } from '../../home/paceModel'
import { useIstNow } from '../../home/useIstNow'
import { DashboardPlayerName } from '../DashboardPlayerName'
import { DrillButton } from '../DrilldownDialog'
import type { DrillRequest } from '../drilldownContext'
import { count, periodLabel, plural, useWholeMoney } from '../insightFormat'
import { countChange, hourSpan, lastBetSplit, peaks, shareText } from './bentoModel'
import { DuoIcon } from '@/ui/duotone/DuoIcon'
import { DASH_ICON, type DashIconKey } from '@/ui/duotone/meanings'
import { Heat } from './Heat'
import { Big, Fill, RankRow, Stack, Tile, type Part, type Tone } from './parts'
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
  heatmap: Array<{ weekday: number; hour: number; bets: number; stake: number }>
  hourly: Array<{ hour: number; bets: number; stake: number; ggr: number }>
  weekdays: Array<{ weekday: number; bets: number; stake: number }>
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
  const split = lastBetSplit(d.funnel)
  // most recent bet, newest first: one hue from strong to faint, the idle part in the neutral fill
  const activity: DonutPart[] = [
    { key: 'today', name: 'Bet today', value: split.today, color: 'var(--acc)', nameNode: <DrillButton drill={{ title: 'Bet today', kind: 'bettors', arg: 'today' }}>Bet today</DrillButton> },
    { key: 'week', name: 'Earlier this week', value: split.week, color: 'color-mix(in srgb, var(--acc) 66%, var(--surf))', nameNode: <DrillButton drill={{ title: 'Bet in 7 days', kind: 'bettors', arg: 'mins:10080' }}>Earlier this week</DrillButton> },
    { key: 'month', name: 'Earlier in 30 days', value: split.month, color: 'color-mix(in srgb, var(--acc) 36%, var(--surf))', nameNode: <DrillButton drill={{ title: 'Bet in 30 days', kind: 'bettors', arg: 'mins:43200' }}>Earlier in 30 days</DrillButton> },
    { key: 'idle', name: 'No bet in 30 days', value: split.idle, color: 'var(--cat-4)' },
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

      <Tile size="w6h2" icon="funnel" label="Funnel" right={<span className={s.quiet}>Now</span>}>
        <div className={s.funnelSplit}>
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
          <div className={s.lastBet}>
            <div className={s.vcapS}>Same players, by their last bet</div>
            <Donut size={124} label="Players by their last bet" parts={activity} format={count} center={count(split.all)} centerSub="players" />
          </div>
        </div>
      </Tile>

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

      {t ? <WhenTile data={t} money={money} /> : null}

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

/** Players who bet in the period, against the same point of the one before, with their run per hour or day on the
 *  kit's line chart (pointer, touch or arrow keys read each slot). The figure opens who they are. */
function ActivePlayers({ pace, busy }: { pace?: Pace; busy: boolean }) {
  const range = useDashboardStore((st) => st.filters.dateRange)
  const now = useIstNow()
  const running = isRunning(range, now.valueOf())
  const words = periodWords(range.preset, running, now.format('HH:mm'))
  const slots = useSlots(pace)
  const cur = pace?.current.totals.activePlayers ?? 0
  const change = pace ? countChange(cur, pace.previousSameTime.activePlayers) : null
  if (!pace || !slots) return <Tile size="w6h2" icon="players" label="Active players" busy={busy} />
  const hushed = running && quiet(pace.current.totals, ['activePlayers'])
  const nowRun = pace.current.points.map((pt) => pt.activePlayers)
  const then = pace.previous.points.map((pt) => pt.activePlayers)
  const names = then.length >= nowRun.length ? slots.prev : slots.cur
  const unit = pace.bucket === 'HOUR' ? 'hour' : 'day'
  return (
    <Tile size="w6h2" icon="players" label="Active players" className={s.active}>
      <Big
        value={<DrillButton drill={{ kind: 'bettors', title: 'Active players' }}>{count(cur)}</DrillButton>}
        sub={change ? <><span className={change.up ? s.pos : s.neg}>{change.text}</span>{` ${words.vs}`}</> : `No change ${words.vs}`}
      />
      <div className={s.chart}>
        <LineChart
          tone="compare"
          height={268}
          label={`Players who bet per ${unit}, ${words.cur.toLowerCase()} against ${words.prevName.toLowerCase()}. Left and right arrow keys read each ${unit}.`}
          categories={sparse(names.axis, Math.max(1, Math.ceil(names.axis.length / 4)))}
          series={[{ name: words.prevName, values: then }, { name: words.cur, values: nowRun }]}
          yTicks={yTicks([0, ...nowRun, ...then], count)}
          initial={Math.max(0, nowRun.length - 1)}
          nowIndex={running ? nowRun.length - 1 : undefined}
          flatNote={hushed ? (range.preset === 'today' ? 'Nobody has played yet today' : 'Nobody has played yet') : undefined}
          format={count}
          title={(i) => names.names[i] ?? ''}
        />
        <Legend a={words.cur} b={words.prevName} />
      </div>
    </Tile>
  )
}

/** The whole row: the busiest and quietest hours, the busiest weekday and the best GGR hour, over bets by IST weekday ×
 *  hour with each hour's bets on all days and each weekday's total. */
function WhenTile({ data, money: showMoney }: { data: TimeData; money: boolean }) {
  const preset = useDashboardStore((st) => st.filters.dateRange.preset)
  const money = useWholeMoney()
  const peak = peaks(data.hourly, data.weekdays)
  const span = data.widened ? `Last ${data.windowDays} days` : periodLabel(preset)
  const all = data.weekdays.reduce((sum, d) => sum + d.bets, 0)
  const callouts: [DashIconKey, string, string, string][] = peak ? [
    ['clock', 'Busiest hour', hourSpan(peak.hour), `${shareText(peak.hourBets, all)} of all bets`],
    ['calendar', 'Busiest day', DAYS[peak.weekday - 1], `${shareText(peak.weekdayShare, 1)} of all bets`],
    ['pulse', 'Quietest hour', hourSpan(peak.quietHour), plural(peak.quietBets, 'bet')],
    ...(showMoney && peak.ggrHour !== null ? [['ggr', 'Best GGR hour', hourSpan(peak.ggrHour), `${money(peak.ggr)} kept`] as [DashIconKey, string, string, string]] : []),
  ] : []
  return (
    <Tile size="w12" icon="clock" label="When players bet" right={<span className={s.quiet}>{`${span} · IST`}</span>}>
      {peak ? (
        <dl className={s.peaks}>
          {callouts.map(([icon, label, value, sub]) => (
            <div key={label} className={s.peakItem}>
              <DuoIcon name={DASH_ICON[icon]} size={20} className={s.peakIcon} />
              <div>
                <dt className={s.peakLabel}>{label}</dt>
                <dd className={s.peak}>{value}</dd>
                <dd className={s.sub}>{sub}</dd>
              </div>
            </div>
          ))}
        </dl>
      ) : <span className={s.sub}>No bets in this window.</span>}
      <Heat cells={data.heatmap} hourly={data.hourly} weekdays={data.weekdays} count={count} money={showMoney ? money : undefined} />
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
