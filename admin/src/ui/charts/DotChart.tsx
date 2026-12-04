import { useRef, type ReactElement } from 'react'
import clsx from 'clsx'
import { usePhonePresentation } from '../components/usePhonePresentation'
import { ChartTip } from './ChartTip'
import { useChartNav } from './useChartNav'
import { clamp, useWidth } from './useWidth'
import styles from './DotChart.module.css'

export interface DotChartProps {
  label: string
  values: readonly number[]
  /** The latest value; later ones cannot be picked. */
  current: number
  /** Where the recent stretch, drawn in mint, starts. */
  highlightFrom: number
  /** Draw the values after `current` faint, as hours still to come. */
  futureFaint?: boolean
  tip: (i: number, hovered: boolean) => string
}

const ROWS = 9

/** A 10px pitch (9px on phones), as many columns as fit, centred. */
function grid(width: number, phone: boolean) {
  const pitch = phone ? 9 : 10
  const cols = Math.max(12, Math.floor(width / pitch))
  return { pitch, cols, ox: (width - (cols - 1) * pitch) / 2 }
}

/** The value at a fractional index, so the matrix can have more columns than there are values. */
function at(values: readonly number[], x: number): number {
  const i = Math.floor(x)
  if (i >= values.length - 1) return values[values.length - 1]
  return values[i] + (values[i + 1] - values[i]) * (x - i)
}

/** An even dot matrix for the dark card: the recent stretch in mint and a yellow marker on the shown value. */
export function DotChart({ label, values, current, highlightFrom, futureFaint = false, tip }: DotChartProps) {
  const ref = useRef<HTMLDivElement>(null)
  const width = useWidth(ref)
  const phone = usePhonePresentation()
  const span = Math.max(1, values.length - 1)
  const { sel, shown, byKey, handlers } = useChartNav({
    count: current + 1,
    fallback: current,
    pick: (e) => {
      const box = e.currentTarget.getBoundingClientRect()
      const g = grid(box.width, phone)
      const col = clamp(Math.round((e.clientX - box.left - g.ox) / g.pitch), 0, g.cols - 1)
      return Math.round((col * span) / (g.cols - 1))
    },
  })

  const { pitch, cols, ox } = grid(width, phone)
  const r = phone ? 2.2 : 2.4
  const height = ROWS * pitch + 4
  const drawn = width > 0 && values.length > 0
  // A loss or a zero draws at the floor (one dot) in the same colour; the tip still says the real number.
  const max = Math.max(0, ...values) * 1.08 || 1
  const colOf = (i: number) => Math.round((i * (cols - 1)) / span)
  const valueAt = (col: number) => at(values, (col * span) / (cols - 1))
  const X = (col: number) => ox + col * pitch
  const Y = (k: number) => height - r - 1 - k * pitch
  const level = (v: number) => clamp(Math.round((v / max) * ROWS), 1, ROWS)
  const [from, to, picked] = [colOf(highlightFrom), colOf(current), colOf(shown)]
  const mx = X(picked)
  const my = Math.max(r + 3, Y(level(valueAt(picked))) - 2)

  const dots: ReactElement[] = []
  for (let col = 0; drawn && col < cols; col++) {
    const future = futureFaint && (col * span) / (cols - 1) > current + 0.001
    const filled = future ? 1 : level(valueAt(col))
    for (let k = 0; k < Math.max(filled, 2); k++) {
      const on = k < filled && !future
      const tone = future ? styles.future : sel !== null && col === picked && on ? styles.picked : on && col >= from && col <= to ? styles.hi : undefined
      const delay = Math.round(120 + col * (420 / cols) + k * 12)
      dots.push(<circle key={`${col}.${k}`} className={clsx(styles.dot, tone)} cx={X(col)} cy={Y(k)} r={r} style={{ animationDelay: `${delay}ms` }} />)
    }
  }

  return (
    <div ref={ref} className={styles.wrap} role="group" aria-label={label} {...handlers}>
      <svg className={styles.svg} viewBox={`0 0 ${width} ${height}`} height={height} aria-hidden="true">
        {drawn ? (
          <>
            <line className={styles.guide} x1={0} x2={width} y1={my} y2={my} />
            <line className={styles.guide} x1={mx} x2={mx} y1={0} y2={height} />
            {dots}
            <circle className={styles.marker} cx={mx} cy={my} r={4.5} />
          </>
        ) : null}
      </svg>
      {values.length > 0 ? (
        <ChartTip tone="light" x={mx} y={my} side={mx < 170 ? 'right' : 'left'} say={byKey ? tip(shown, true) : undefined}>
          {tip(shown, sel !== null)}
        </ChartTip>
      ) : null}
    </div>
  )
}
