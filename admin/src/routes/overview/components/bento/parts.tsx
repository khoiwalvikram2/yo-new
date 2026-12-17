import type { CSSProperties, ReactNode } from 'react'
import clsx from 'clsx'
import { Skeleton } from '@/ui/components/Skeleton'
import { DuoIcon } from '@/ui/duotone/DuoIcon'
import { Watermark } from '@/ui/duotone/Watermark'
import { DASH_ICON, type DashIconKey } from '@/ui/duotone/meanings'
import { DrillButton } from '../DrilldownDialog'
import { useDrilldown, type DrillRequest } from '../drilldownContext'
import { WEEKDAYS } from '../insightFormat'
import { fillOf, heatGrid, shareText, sparkPoints } from './bentoModel'
import s from './bento.module.css'

/* The pieces every Bento tile is made of (the owner's mockup of 2026-12-16, vers.js v3): the tile, its big figure,
   a fill bar, a stacked share bar with its legend, a sparkline and the weekday × hour heatmap. */

export type TileSize = 'w3' | 'w6' | 'w3h2' | 'w6h2'

/** One tile: a neutral icon and label over its body. With a drill (and a drill-down to open) the whole tile is one
 *  button; otherwise a plain region. Small tiles (w3) carry their icon as a watermark. */
export function Tile({ icon, label, right, size, drill, busy, className, children }: {
  icon: DashIconKey
  label: string
  right?: ReactNode
  size: TileSize
  drill?: DrillRequest
  busy?: boolean
  className?: string
  children?: ReactNode
}) {
  const open = useDrilldown()
  const body = (
    <>
      {size === 'w3' ? <Watermark name={DASH_ICON[icon]} /> : null}
      <span className={s.head}>
        <DuoIcon name={DASH_ICON[icon]} size={16} className={s.hicon} />
        <span className={s.label}>{label}</span>
        <span className={s.grow} />
        {right}
      </span>
      {busy ? <Skeleton width="full" height={72} radius="card" /> : children}
    </>
  )
  const cls = clsx(s.tile, s[size], className)
  if (drill && open && !busy) {
    return (
      <button type="button" className={clsx(cls, s.open)} onClick={() => open({ title: label, ...drill })} aria-haspopup="dialog">
        {body}
      </button>
    )
  }
  return <section className={cls} aria-label={label} aria-busy={busy || undefined}>{body}</section>
}

/** The tile's figure and one quiet line under it. */
export function Big({ value, sub }: { value: ReactNode; sub?: ReactNode }) {
  return (
    <>
      <span className={s.value}>{value}</span>
      {sub ? <span className={s.sub}>{sub}</span> : null}
    </>
  )
}

/** A thin bar filled to part ÷ whole. */
export function Fill({ part, whole }: { part: number; whole: number }) {
  return <span className={s.bar} aria-hidden="true"><i style={{ width: `${fillOf(part, whole)}%` }} /></span>
}

/** Colours a share bar may use, by meaning (tokens only). */
export type Tone = 't1' | 't2' | 'warn' | 'grey' | 'faint' | 'ink'

export interface Part {
  label: string
  value: number
  tone: Tone
  /** The rows behind the part, for the drill-down. */
  drill?: DrillRequest
}

/** One bar split into its parts; `legend` lists each part's count and share, so no part rests on colour alone. */
export function Stack({ label, parts, small, legend }: { label: string; parts: readonly Part[]; small?: boolean; legend?: boolean }) {
  const total = parts.reduce((sum, p) => sum + Math.max(0, p.value), 0)
  const named = parts.map((p) => `${p.label} ${p.value.toLocaleString('en-IN')}`).join(', ')
  return (
    <>
      <span className={clsx(s.stack, small && s.small)} role="img" aria-label={`${label}: ${named}`}>
        {parts.filter((p) => p.value > 0).map((p) => (
          <i key={p.label} className={s[p.tone]} style={{ flexGrow: p.value }} title={`${p.label}: ${p.value.toLocaleString('en-IN')}`} />
        ))}
      </span>
      {legend ? (
        <ul className={s.legend}>
          {parts.map((p) => (
            <li key={p.label}>
              <i className={clsx(s.swatch, s[p.tone])} aria-hidden="true" />
              {p.drill ? <DrillButton drill={{ title: p.label, ...p.drill }}>{p.label}</DrillButton> : p.label}
              <b>{p.value.toLocaleString('en-IN')}</b>
              <em>{shareText(Math.max(0, p.value), total)}</em>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  )
}

/** The window so far (solid) over the one before (dashed), no axes. */
export function Spark({ now, before }: { now: readonly number[]; before: readonly number[] }) {
  const h = 44
  const slots = Math.max(now.length, before.length)
  const max = Math.max(1, ...now, ...before)
  return (
    <svg className={s.spark} viewBox={`0 0 100 ${h}`} preserveAspectRatio="none" aria-hidden="true">
      {before.length ? <polyline className={s.prev} points={sparkPoints(before, slots, max, h)} /> : null}
      <polyline className={s.cur} points={sparkPoints(now, slots, max, h)} />
    </svg>
  )
}

/** Bets by IST weekday and hour, each cell shaded by its share of the busiest one. */
export function MiniHeat({ cells, format }: { cells: readonly { weekday: number; hour: number; bets: number }[]; format: (v: number) => string }) {
  const { grid, max } = heatGrid(cells)
  return (
    <div className={s.heat} role="img" aria-label={`Bets by IST weekday and hour; busiest cell ${format(max)} bets`}>
      {grid.map((row, d) => (
        <div key={WEEKDAYS[d]} className={s.heatRow}>
          <span>{WEEKDAYS[d][0]}</span>
          {row.map((v, hour) => (
            <i key={hour} style={{ '--a': (0.07 + 0.93 * (max > 0 ? v / max : 0)).toFixed(3) } as CSSProperties} title={`${WEEKDAYS[d]} ${String(hour).padStart(2, '0')}:00 · ${format(v)} bets`} />
          ))}
        </div>
      ))}
      <div className={s.heatAxis} aria-hidden="true"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>
    </div>
  )
}

/** A ranked row: its place, a name with a quiet line, an optional bar and the figure. */
export function RankRow({ rank, name, note, bar, value }: { rank: number; name: ReactNode; note?: ReactNode; bar?: { fill: number; loss?: boolean }; value: ReactNode }) {
  return (
    <li className={s.row}>
      <span className={s.rank} aria-hidden="true">{rank}</span>
      <span className={s.who}>{name}{note ? <em>{note}</em> : null}</span>
      {bar ? <span className={clsx(s.cellbar, bar.loss && s.loss)} aria-hidden="true"><i style={{ width: `${bar.fill}%` }} /></span> : null}
      <b>{value}</b>
    </li>
  )
}
