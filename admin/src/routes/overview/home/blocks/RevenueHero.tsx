import clsx from 'clsx'
import { IconChevronRight } from '@tabler/icons-react'
import { LineChart } from '@/ui/charts/LineChart'
import { Skeleton } from '@/ui/components/Skeleton'
import { strokeFor } from '@/ui/components/icons'
import { DuoIcon } from '@/ui/duotone/DuoIcon'
import { DASH_ICON } from '@/ui/duotone/meanings'
import { yTicks } from '../homeModel'
import { cumulative, quiet, sameTimeChange, val } from '../paceModel'
import { useOverview } from '../overviewContext'
import { useOpenDetail } from '../detail/DetailContext'
import { FAILED, HeroDelta, Legend, sparse, useSlots } from './parts'
import s from './blocks.module.css'

const pad = (n: number) => String(n).padStart(2, '0')

/** Net revenue: the figure, its change against the same point of the comparison, and its running total hour by hour
 *  (Today) or day by day against the comparison's. A quiet day shows ₹0 in grey, the comparison as a ghost and a way
 *  to the last 7 days. */
export function RevenueHero() {
  const { data, words, running, preset, money, short, setPreset } = useOverview()
  const openDetail = useOpenDetail()
  const { data: pace, loading } = data.pace
  const slots = useSlots(pace)
  if (!pace || !slots) {
    return (
      <section className={s.hero} aria-label="Net revenue" aria-busy={loading || undefined}>
        {loading ? <Skeleton width="full" height={260} radius="card" /> : <p className={s.heroNote}>{FAILED}</p>}
      </section>
    )
  }
  const cur = pace.current.totals
  const same = pace.previousSameTime
  const hushed = running && quiet(cur, ['turnover', 'ggr', 'ngr', 'bets'])
  const hourly = pace.bucket === 'HOUR'
  // A running total starts at 0 at the window's start, then one point at the end of each slot.
  const now = [0, ...cumulative(pace.current.points, 'ngr')]
  const then = [0, ...cumulative(pace.previous.points, 'ngr')]
  const n = Math.max(then.length, slots.cur.axis.length + 1)
  const categories = hourly
    ? Array.from({ length: n }, (_, i) => (i % 6 === 0 ? `${pad(i)}:00` : ''))
    : sparse(['Start', ...slots.prev.axis.map((_, i) => slots.cur.axis[i] ?? '')])
  const title = (i: number) => (i === 0 ? (hourly ? 'Midnight' : 'Start') : hourly ? `By ${pad(i)}:00` : `By end of ${slots.cur.names[i - 1] ?? `day ${i}`}`)
  const unit = hourly ? 'hour' : 'day'

  return (
    <section className={s.hero} aria-label="Net revenue">
      <div className={s.hhead}>
        <button type="button" className={s.heroOpen} onClick={() => openDetail('metric:ngr')}>
          <span className={s.heroLabel}><DuoIcon name={DASH_ICON.ngr} size={18} />Net revenue (NGR)</span>
          <span className={clsx(s.hv, hushed && s.muted)}>{money(hushed ? 0 : val(cur.ngr) ?? 0)}</span>
        </button>
        <Legend a={words.cur} b={words.prevName} />
      </div>
      {hushed ? (
        <span className={s.heroDelta}>
          <span className={s.vs}>
            {`${words.prev}: ${money(val(same.ngr) ?? 0)}`}
            {preset === 'today' ? ` · whole day ${money(val(pace.previous.totals.ngr) ?? 0)}` : ''}
          </span>
          {preset === 'today' ? (
            <button type="button" className={s.ghostBtn} onClick={() => setPreset('last7days')}>
              See last 7 days
              <IconChevronRight size={14} stroke={strokeFor(14)} aria-hidden="true" />
            </button>
          ) : null}
        </span>
      ) : (
        <HeroDelta change={sameTimeChange(cur.ngr, same.ngr)} vs={words.vs} />
      )}
      <div className={s.hchart}>
        <LineChart
          tone="hero"
          label={`Net revenue, running total ${unit} by ${unit}, ${words.cur.toLowerCase()} against ${words.prevName.toLowerCase()}. Left and right arrow keys read each ${unit}.`}
          categories={categories}
          series={[{ name: words.prevName, values: then }, { name: words.cur, values: now }]}
          yTicks={yTicks([0, ...now, ...then], short)}
          initial={now.length - 1}
          nowIndex={running ? now.length - 1 : undefined}
          flatNote={hushed ? (preset === 'today' ? 'Nothing settled yet today' : 'Nothing settled yet') : undefined}
          format={money}
          title={title}
        />
      </div>
      <span className={s.hcap}>{`Running total, ${unit} by ${unit}`}</span>
    </section>
  )
}
