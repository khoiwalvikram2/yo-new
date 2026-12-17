import { useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import clsx from 'clsx'
import { ChartTip } from '@/ui/charts/ChartTip'
import { WEEKDAYS } from '../insightFormat'
import { heatGrid, heatMove, hourSpan, shareText } from './bentoModel'
import s from './bento.module.css'

export interface HeatCell {
  weekday: number
  hour: number
  bets: number
  stake?: number
}

interface Total {
  bets: number
  stake: number
}

/** A picked place: d 0..6 a weekday, -1 the hours' all-days bars; h 0..23 an hour, 24 the weekday's total. */
interface Picked {
  d: number
  h: number
  /** Where the label goes, in px from the grid's top left corner. */
  x: number
  y: number
  byKey: boolean
}

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const AXIS = [0, 3, 6, 9, 12, 15, 18, 21]
const KEY = [0.07, 0.3, 0.53, 0.77, 1]
const alpha = (v: number, max: number) => (0.07 + 0.93 * (max > 0 ? v / max : 0)).toFixed(3)
const share = (v: number, max: number) => `${max > 0 ? (v / max) * 100 : 0}%`

/** Bets by IST weekday and hour, each cell shaded by its share of the busiest one, with each hour's bets on all days
 *  in bars above and each weekday's total beside its row. Pointer, touch or the arrow keys pick a cell, bar or total;
 *  its label reads the bets and (with `money`) the stake. */
export function Heat({ cells, hourly, weekdays, count, money }: {
  cells: readonly HeatCell[]
  hourly: readonly { hour: number; bets: number; stake: number }[]
  weekdays: readonly { weekday: number; bets: number; stake: number }[]
  count: (v: number) => string
  money?: (v: number) => string
}) {
  const box = useRef<HTMLDivElement>(null)
  const [picked, setPicked] = useState<Picked | null>(null)
  const { grid, stake, max } = heatGrid(cells)
  const byHour: Total[] = Array.from({ length: 24 }, (_, h) => ({ bets: 0, stake: 0, ...hourly.find((r) => r.hour === h) }))
  const byDay: Total[] = Array.from({ length: 7 }, (_, d) => ({ bets: 0, stake: 0, ...weekdays.find((r) => r.weekday === d + 1) }))
  const hourMax = Math.max(0, ...byHour.map((r) => r.bets))
  const dayMax = Math.max(0, ...byDay.map((r) => r.bets))
  const allBets = byDay.reduce((sum, r) => sum + r.bets, 0)

  const pick = (d: number, h: number, byKey: boolean) => {
    const wrap = box.current
    const el = wrap?.querySelector<HTMLElement>(`[data-d="${d}"][data-h="${h}"]`)
    if (!wrap || !el) return
    const a = wrap.getBoundingClientRect()
    const b = el.getBoundingClientRect()
    if (getComputedStyle(el).display === 'none') return // a phone leaves out the weekday totals
    // Beside the mark, on the side with room, so the label never runs off the tile.
    const left = h >= 12
    setPicked({ d, h, byKey, x: (left ? b.left : b.right) - a.left, y: b.top - a.top + b.height / 2 })
  }
  const onPointer = (e: PointerEvent<HTMLDivElement>) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-d]')
    if (!el) return
    const d = Number(el.dataset.d)
    const h = Number(el.dataset.h)
    if (picked?.d !== d || picked.h !== h) pick(d, h, false)
  }
  const busiest = (): [number, number] => {
    for (let d = 0; d < 7; d++) for (let h = 0; h < 24; h++) if (max > 0 && grid[d][h] === max) return [d, h]
    return [0, 0]
  }

  const read = (p: Picked): [string, string] => {
    const staked = (v: number) => (money ? ` · ${money(v)} staked` : '')
    if (p.d === -1) return [`${hourSpan(p.h)} · all days`, `${count(byHour[p.h].bets)} bets${staked(byHour[p.h].stake)}`]
    if (p.h === 24) return [`${DAY_NAMES[p.d]}s`, `${count(byDay[p.d].bets)} bets${staked(byDay[p.d].stake)} · ${shareText(byDay[p.d].bets, allBets)} of bets`]
    return [`${WEEKDAYS[p.d]} · ${hourSpan(p.h)}`, `${count(grid[p.d][p.h])} bets${staked(stake[p.d][p.h])}`]
  }
  const [title, line] = picked ? read(picked) : ['', '']
  const on = (d: number, h: number) => picked?.d === d && picked.h === h

  return (
    <div className={s.heatWrap}>
      <div
        ref={box}
        className={s.heat}
        role="group"
        aria-label={`Bets by IST weekday and hour; busiest cell ${count(max)} bets. Arrow keys read each hour; up past Monday reads the hour on all days, right past 23:00 the day's total.`}
        tabIndex={0}
        onPointerMove={onPointer}
        onPointerDown={onPointer}
        // A lifted finger also leaves; only a mouse leaving clears, so a tapped cell stays readable.
        onPointerLeave={(e) => { if (e.pointerType === 'mouse') setPicked(null) }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') return setPicked(null)
          const to = heatMove(picked ? [picked.d, picked.h] : null, e.key, busiest())
          if (!to) return
          e.preventDefault()
          pick(to[0], to[1], true)
        }}
        onBlur={() => setPicked(null)}
      >
        <div className={clsx(s.heatRow, s.heatTop)}>
          <span className={s.heatCap}>All days</span>
          {byHour.map((r, h) => (
            <i key={h} data-d={-1} data-h={h} className={clsx(on(-1, h) && s.heatPick)}><b style={{ height: share(r.bets, hourMax) }} /></i>
          ))}
          <span />
        </div>
        {grid.map((row, d) => (
          <div key={WEEKDAYS[d]} className={s.heatRow}>
            <span className={clsx(picked?.d === d && s.heatOn)}>{WEEKDAYS[d]}</span>
            {row.map((v, h) => (
              <i key={h} data-d={d} data-h={h} className={clsx(on(d, h) && s.heatPick)} style={{ '--a': alpha(v, max) } as CSSProperties} />
            ))}
            <span data-d={d} data-h={24} className={clsx(s.heatSide, on(d, 24) && s.heatOn)}>
              <i style={{ '--w': dayMax > 0 ? byDay[d].bets / dayMax : 0 } as CSSProperties} />
              <b>{count(byDay[d].bets)}</b>
            </span>
          </div>
        ))}
        <div className={s.heatAxis} aria-hidden="true">
          {AXIS.map((h) => <span key={h} style={{ gridColumn: `${h + 2} / span 3` }}>{String(h).padStart(2, '0')}</span>)}
        </div>
        {picked ? (
          <ChartTip x={picked.x} y={picked.y} side={picked.h >= 12 ? 'left' : 'right'} say={picked.byKey ? `${title}: ${line}` : undefined}>
            <span className={s.tipBody}>
              <b>{title}</b>
              <span>{line}</span>
            </span>
          </ChartTip>
        ) : null}
      </div>
      <div className={s.heatKey} aria-hidden="true">
        <span>Fewer bets</span>
        {KEY.map((a) => <i key={a} style={{ '--a': a } as CSSProperties} />)}
        <span>More</span>
      </div>
    </div>
  )
}
