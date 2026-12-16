import clsx from 'clsx'
import { IconUsers } from '@tabler/icons-react'
import { EmptyState } from '@/ui/components/EmptyState'
import { count, plural } from '../../components/insightFormat'
import type { PacePoint } from '../paceModel'
import { ChangeLine, Hero, ListState, Note, Row, Rows, Section, SlotChart } from './detailShared'
import { perSlot, previousPoint, quietToday, runningTotal, timeOf, useDrill, useMoneyWords, type DetailCtx, type DrillRow } from './detailModel'
import styles from './detail.module.css'

type PlayersId = 'active' | 'new' | 'ftd' | 'ret'

const FIGURE = { active: 'activePlayers', new: 'newPlayers', ftd: 'firstDeposits', ret: 'returningPlayers' } as const
/** The list under each figure: its drill-down, and what it is called. Returning players have no list of their own. */
const LIST = {
  active: { kind: 'bettors', arg: null, title: 'Most active' },
  new: { kind: 'players', arg: 'registered:period', title: 'Latest' },
  ftd: { kind: 'first_depositors', arg: null, title: 'Latest' },
  ret: null,
} as const
const DEFINITIONS: Record<PlayersId, string> = {
  active: 'Players who placed at least one bet in the period.',
  new: 'Accounts created in the period.',
  ftd: 'Players whose first ever deposit landed in the period.',
  ret: 'Players who bet in the period and signed up before it began.',
}

/** A players figure (mockup BUILD.players): value and change, the period slot by slot, the players behind it, and
 *  what it counts. Distinct counts are drawn slot by slot; sign-ups and first deposits as a running total. */
export function PlayersDetail({ ctx, id }: { ctx: DetailCtx; id: PlayersId }) {
  const { drill: money } = useMoneyWords()
  const list = LIST[id]
  const pace = ctx.data.pace.data
  const quiet = !!pace && quietToday(ctx, [pace.current.totals[FIGURE[id]]])
  const drill = useDrill(ctx, list?.kind ?? 'players', list?.arg ?? null, 8, !list || quiet)
  if (!pace) return <ListState loading={ctx.data.pace.loading} error={ctx.data.pace.error ?? true} empty={false} emptyTitle="" />

  const key = FIGURE[id]
  const cur = pace.current.totals[key]
  const prev = previousPoint(ctx)?.[key] ?? null
  if (quiet) {
    return (
      <>
        <Hero value="0" muted>{`${ctx.words.prev}: ${prev === null ? '—' : count(prev)}`}</Hero>
        <EmptyState inset="none" icon={<IconUsers size={20} stroke={1.75} />} title="Nobody yet today" />
        <Note>{DEFINITIONS[id]}</Note>
      </>
    )
  }

  const distinct = id === 'active' || id === 'ret'
  const series = (points: readonly PacePoint[]) => (distinct ? points.map((p) => p[key]) : runningTotal(points.map((p) => p[key])))
  const c = (row: DrillRow, k: string) => drill.cell(row, k)
  const via = (row: DrillRow) => (c(row, 'agent') ? ` · via ${c(row, 'agent')}` : '')
  const line = (row: DrillRow) => {
    if (id === 'active') return { amount: plMoney(row), secondary: `${plural(Number(c(row, 'bets') ?? 0), 'bet')}${via(row)}` }
    if (id === 'new') return { amount: null, secondary: `Signed up ${timeOf(c(row, 'registered'))}${via(row)}` }
    return { amount: ctx.money ? money(c(row, 'amount'), row.currency) : null, secondary: [c(row, 'source'), timeOf(c(row, 'at'))].filter(Boolean).join(' · ') }
  }
  // The player's own result: a win for them in the gain colour, with its sign.
  function plMoney(row: DrillRow) {
    const text = ctx.money ? money(c(row, 'player_pl'), row.currency) : null
    if (!text) return null
    const up = Number(c(row, 'player_pl')) > 0
    return <span className={clsx(up && styles.pos)}>{up ? `+${text}` : text}</span>
  }

  return (
    <>
      <Hero value={count(cur)}>
        <ChangeLine cur={cur} prev={prev} vs={ctx.words.vs} format={count} />
      </Hero>
      <Section title={perSlot(ctx)}>
        <SlotChart ctx={ctx} label={distinct ? `${id === 'active' ? 'Active' : 'Returning'} players per slot` : `${id === 'new' ? 'Sign-ups' : 'First deposits'}, running total`} cur={series(pace.current.points)} prev={series(pace.previous.points)} format={count} tick={count} />
      </Section>
      {list ? (
        <Section title={list.title}>
          <ListState loading={drill.loading} error={drill.error} empty={!!drill.d && !drill.d.rows.length} emptyTitle="Nobody to show" />
          {drill.d?.rows.length ? (
            <Rows label={list.title}>
              {drill.d.rows.map((row) => (
                <Row
                  key={row.id}
                  primary={c(row, 'username') ?? '—'}
                  {...line(row)}
                  onOpen={row.playerId !== null && !ctx.crossSite ? () => ctx.open(`player:${row.playerId}`) : undefined}
                />
              ))}
            </Rows>
          ) : null}
        </Section>
      ) : null}
      <Note>{DEFINITIONS[id]}</Note>
    </>
  )
}
