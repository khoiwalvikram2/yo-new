import { LineChart } from '@/ui/charts/LineChart'
import { yTicks } from '../homeModel'
import { quiet, sameTimeChange, type PaceKey } from '../paceModel'
import { useOverview } from '../overviewContext'
import type { DetailKey } from '../detail/detailKeys'
import { BlockCard, CardLink, Delta, Failed, Fig, Legend, PrevLine, sparse, useSlots } from './parts'
import s from './blocks.module.css'

const MINIS: { label: string; key: PaceKey; open: DetailKey }[] = [
  { label: 'New sign-ups', key: 'newPlayers', open: 'players:new' },
  { label: 'First deposits', key: 'firstDeposits', open: 'players:ftd' },
  { label: 'Returning', key: 'returningPlayers', open: 'players:ret' },
]

/** Players: active (who bet) with its change, new sign-ups, first deposits and returning, and players who bet per hour or
 *  day against the comparison. Counts only, so a role without money rights sees all of it. */
export function PlayersCard() {
  const { data, words, running, preset, count } = useOverview()
  const { data: pace, loading } = data.pace
  const slots = useSlots(pace)
  const link = <CardLink tab="players">Players tab</CardLink>
  if (!pace || !slots) return <BlockCard title="Players" icon="players" busy={loading} link={link}>{loading ? null : <Failed />}</BlockCard>
  const cur = pace.current.totals
  const same = pace.previousSameTime
  const hushed = running && quiet(cur, ['activePlayers', 'newPlayers', 'firstDeposits'])
  const now = pace.current.points.map((p) => p.activePlayers)
  const then = pace.previous.points.map((p) => p.activePlayers)
  const names = then.length >= now.length ? slots.prev : slots.cur
  const unit = pace.bucket === 'HOUR' ? 'hour' : 'day'
  const sub = (key: PaceKey) => (hushed ? <PrevLine value={count(Number(same[key]) || 0)} /> : <Delta change={sameTimeChange(Number(cur[key]), Number(same[key]))} kind="count" />)

  return (
    <BlockCard title="Players" icon="players" link={link} split>
      <div className={s.figs}>
        <Fig label="Active players" value={count(cur.activePlayers)} muted={hushed} open="players:active" sub={sub('activePlayers')} />
        <div className={s.minis}>
          {MINIS.map((m) => (
            <Fig key={m.key} size="mini" label={m.label} value={count(Number(cur[m.key]) || 0)} muted={hushed} open={m.open} sub={sub(m.key)} />
          ))}
        </div>
      </div>
      <div className={s.viz}>
        <div className={s.vcap}>{`Players who bet, per ${unit}`}</div>
        <LineChart
          tone="compare"
          label={`Players who bet per ${unit}, ${words.cur.toLowerCase()} against ${words.prevName.toLowerCase()}. Left and right arrow keys read each ${unit}.`}
          categories={sparse(names.axis)}
          series={[{ name: words.prevName, values: then }, { name: words.cur, values: now }]}
          yTicks={yTicks([0, ...now, ...then], count)}
          initial={Math.max(0, now.length - 1)}
          nowIndex={running ? now.length - 1 : undefined}
          flatNote={hushed ? (preset === 'today' ? 'Nobody has played yet today' : 'Nobody has played yet') : undefined}
          format={count}
          title={(i) => names.names[i] ?? ''}
        />
        <Legend a={words.cur} b={words.prevName} />
      </div>
    </BlockCard>
  )
}
