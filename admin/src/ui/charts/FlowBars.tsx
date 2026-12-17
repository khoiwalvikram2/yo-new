import { useRef } from 'react'
import clsx from 'clsx'
import { ChartTip } from './ChartTip'
import { useChartNav } from './useChartNav'
import { clamp, useWidth } from './useWidth'
import styles from './FlowBars.module.css'

export interface FlowBarsProps {
  label: string
  /** One name per slot ("18:00", "Mon 14 Dec"); the axis shows about six of them, the tooltip each. */
  categories: readonly string[]
  /** Money in, drawn above the line; shorter than the categories when the later slots have not come yet. */
  up: readonly number[]
  /** Money out, drawn below the line. */
  down: readonly number[]
  /** What the two are called in the tooltip and the slots' labels. @default ['Deposits', 'Withdrawals'] */
  names?: readonly [string, string]
  format: (v: number) => string
  /** The axis' figure (the largest bar); `format` when omitted. */
  tick?: (v: number) => string
  /** A quiet period: the bars are a ghost of the comparison, with this note over the plot. */
  flatNote?: string
}

const HEIGHT = 132
/** shortcut: the tooltip's usual width, estimated rather than measured, so it turns before the right edge. */
const TIP_W = 190

/** Money in above the line and money out below it, one slot per hour or day; pointer, touch or the arrow keys pick a
 *  slot and its tooltip says both. */
export function FlowBars({ label, categories, up, down, names = ['Deposits', 'Withdrawals'], format, tick = format, flatNote }: FlowBarsProps) {
  const ref = useRef<HTMLDivElement>(null)
  const width = useWidth(ref)
  const n = categories.length
  const filled = Math.max(up.length, down.length)
  const { sel, shown, byKey, handlers } = useChartNav({
    count: n,
    fallback: Math.max(0, filled - 1),
    pick: (e) => {
      const box = e.currentTarget.getBoundingClientRect()
      return Math.floor(((e.clientX - box.left) / box.width) * n)
    },
  })
  const max = Math.max(0, ...up, ...down) || 1
  const share = (v: number | undefined) => `${clamp((v ?? 0) / max, 0, 1) * 100}%`
  const has = (i: number) => Number.isFinite(up[i]) || Number.isFinite(down[i])
  const told = (i: number) => `${categories[i]} · ${names[0]} ${format(up[i] ?? 0)} · ${names[1]} ${format(down[i] ?? 0)}`
  const step = Math.max(1, Math.ceil(n / 6))
  const x = (shown + 0.5) * (width / Math.max(1, n))

  return (
    <div ref={ref} className={clsx(styles.wrap, flatNote !== undefined && styles.ghost)} role="group" aria-label={label} {...handlers}>
      <div className={styles.plot} style={{ height: HEIGHT }}>
        <span className={styles.axis} aria-hidden="true" />
        <span className={clsx(styles.tick, styles.top)} aria-hidden="true">{tick(max)}</span>
        <span className={clsx(styles.tick, styles.bottom)} aria-hidden="true">{tick(max)}</span>
        <div className={styles.slots}>
          {categories.map((_, i) => (
            <span key={`${i}:${up[i]}:${down[i]}`} className={clsx(styles.slot, i === sel && styles.sel)} role={has(i) ? 'img' : undefined} aria-label={has(i) ? told(i) : undefined}>
              <span className={styles.half}>{Number.isFinite(up[i]) ? <i className={styles.in} style={{ height: share(up[i]) }} /> : null}</span>
              <span className={styles.half}>{Number.isFinite(down[i]) ? <i className={styles.out} style={{ height: share(down[i]) }} /> : null}</span>
            </span>
          ))}
        </div>
        {flatNote !== undefined ? <span className={styles.flat}>{flatNote}</span> : null}
        {sel !== null ? <span className={styles.cross} style={{ left: x }} aria-hidden="true" /> : null}
      </div>
      <div className={styles.axisX} aria-hidden="true">
        {categories.map((c, i) => (i % step === 0 || (i === n - 1 && (n - 1) % step >= step * 0.75) ? <span key={i} style={{ left: `${((i + 0.5) / n) * 100}%` }}>{c}</span> : null))}
      </div>
      {n > 0 && has(shown) ? (
        <ChartTip x={x} y={HEIGHT / 2} side={x + 16 + TIP_W > width ? 'left' : 'right'} say={byKey ? told(shown) : undefined}>
          {sel === null ? null : (
            <span className={styles.tipBody}>
              <b>{categories[sel]}</b>
              <span className={styles.row}><i className={styles.in} aria-hidden="true" /><span className={styles.name}>{names[0]}</span> <b>{format(up[sel] ?? 0)}</b></span>
              <span className={styles.row}><i className={styles.out} aria-hidden="true" /><span className={styles.name}>{names[1]}</span> <b>{format(down[sel] ?? 0)}</b></span>
            </span>
          )}
        </ChartTip>
      ) : null}
    </div>
  )
}
