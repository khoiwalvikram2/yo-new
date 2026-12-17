import { useId, useRef } from 'react'
import clsx from 'clsx'
import { usePhonePresentation } from '../components/usePhonePresentation'
import { ChartTip } from './ChartTip'
import { useChartNav } from './useChartNav'
import { useWidth } from './useWidth'
import styles from './LineChart.module.css'

export interface LineSeries {
  name: string
  /** One value per category. */
  values: readonly number[]
  /** A denser line to draw, passing through `values` at each category. */
  points?: readonly number[]
}

export interface LineChartProps {
  label: string
  categories: readonly string[]
  /** The first is drawn as a dashed ink line, the second as a solid grey line over a striped area. */
  series: readonly [LineSeries, LineSeries]
  yTicks: readonly { value: number; label: string }[]
  initial: number
  format: (v: number) => string
  title: (i: number) => string
  /** `compare`: the first series is the comparison (dashed grey), the second the current one (solid accent over
   *  its area). `hero`: the same on the dark card, the current one in mint. @default 'default' */
  tone?: 'default' | 'compare' | 'hero'
  /** Marks this category on the second series with a dot: where a running period has got to. */
  nowIndex?: number
  /** A quiet period: the second series is not drawn, only the first (the comparison) with this note over the plot. */
  flatNote?: string
  /** The plot's height in px, for a card taller than the usual one. @default 188 */
  height?: number
}

const TOP = 14
/** The x labels' strip under the base line. */
const AXIS = 26
/** shortcut: the tooltip's usual width, estimated rather than measured; measure it if titles or values grow long. */
const TIP_W = 180
/** shortcut: half the two-row tooltip's height, estimated the same way; keeps it between the top and the base line. */
const TIP_HALF_H = 42

const f = (n: number) => n.toFixed(1)
// The left gutter fits the longest y label (about 6.4px a character at the tick size), so "−₹10,000" never spills out.
const plotX = (width: number, phone: boolean, ticks: readonly { label: string }[]) => {
  const longest = Math.max(0, ...ticks.map((t) => t.label.length))
  return { left: Math.max(phone ? 36 : 42, Math.ceil(longest * 6.4 + 12)), right: width - 8 }
}

/** A smooth curve through every point: Catmull-Rom, written as cubic Béziers. */
function smooth(a: readonly number[], X: (i: number) => number, Y: (v: number) => number): string {
  return a
    .map((v, i) => {
      if (i === 0) return `M${f(X(0))},${f(Y(v))}`
      const d = (X(i) - X(i - 1)) / 3
      const p0 = a[i - 2] ?? a[i - 1]
      const p3 = a[i + 1] ?? v
      return `C${f(X(i - 1) + d)},${f(Y(a[i - 1] + (v - p0) / 6))} ${f(X(i) - d)},${f(Y(v - (p3 - a[i - 1]) / 6))} ${f(X(i))},${f(Y(v))}`
    })
    .join('')
}

/** Two lines through the year: no grid and no line-end labels; the picked category reads out in a frosted tooltip. */
export function LineChart({ label, categories, series, yTicks, initial, format, title, tone = 'default', nowIndex, flatNote, height: HEIGHT = 188 }: LineChartProps) {
  const BASE = HEIGHT - AXIS
  const drawKey = series.map((x) => x.values.join(',')).join('|')
  const ref = useRef<HTMLDivElement>(null)
  const width = useWidth(ref)
  const phone = usePhonePresentation()
  const id = useId().replace(/[^\w-]/g, '')
  const last = Math.max(1, categories.length - 1)
  const { sel, shown, byKey, handlers } = useChartNav({
    count: categories.length,
    fallback: initial,
    pick: (e) => {
      const box = e.currentTarget.getBoundingClientRect()
      const { left, right } = plotX(box.width, phone, yTicks)
      return Math.round(((e.clientX - box.left - left) / (right - left)) * last)
    },
  })

  const { left, right } = plotX(width, phone, yTicks)
  // A comparison chart reads only where the pointer or arrow keys are, so the pinned tip never covers the other line.
  const pinned = tone === 'default' || sel !== null
  const [first, second] = series
  const lines = series.map((s) => s.points ?? s.values)
  const all = [...lines.flat(), ...yTicks.map((t) => t.value)]
  const [lo, hi] = [Math.min(...all), Math.max(...all)]
  // Room under the lowest point, so the striped area reads as an area and not a strip; a comparison counts from 0.
  const floor = tone === 'default' ? lo - (hi - lo) * 0.2 : Math.min(0, lo)
  const range = hi + (hi - lo) * 0.02 - floor || 1
  const Y = (v: number) => BASE - ((BASE - TOP) * (v - floor)) / range
  const along = (count: number) => (i: number) => left + ((right - left) * i) / Math.max(1, count - 1)
  const cx = along(categories.length)
  // A denser line spreads over the whole width; plain values sit on their categories, so a shorter one stops early.
  const xs = series.map((s) => (s.points ? along(s.points.length) : cx))
  const [path1, path2] = lines.map((line, k) => smooth(line, xs[k], Y))
  const end2 = xs[1](lines[1].length - 1)
  const ghost = flatNote !== undefined
  const now = nowIndex !== undefined && !ghost && Number.isFinite(second.values[nowIndex]) ? nowIndex : null

  const drawn = width > 0 && categories.length > 0
  const px = cx(shown)
  // A series shorter than the categories has no value for the later ones: it draws and says nothing there.
  const has = (s: LineSeries) => Number.isFinite(s.values[shown])
  const drawn2 = has(second) && !ghost
  // The comparison tones read the current figure first.
  const told = (tone === 'default' ? series : [second, first]).filter(has)
  const y1 = has(first) ? Y(first.values[shown]) : BASE
  const side = px + 16 + TIP_W > width ? 'left' : 'right'

  return (
    <div ref={ref} className={clsx(styles.wrap, styles[tone])} role="group" aria-label={label} {...handlers}>
      <svg className={styles.svg} viewBox={`0 0 ${width} ${HEIGHT}`} height={HEIGHT} aria-hidden="true">
        {drawn ? (
          <>
            <defs>
              <pattern id={`${id}s`} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(28)">
                <rect className={styles.stripe} width="2" height="7" />
              </pattern>
              <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="white" />
                <stop offset="1" stopColor="white" stopOpacity=".15" />
              </linearGradient>
              <mask id={`${id}m`}>
                <rect x="0" y={TOP} width={width} height={BASE - TOP} fill={`url(#${id}g)`} />
              </mask>
            </defs>
            {yTicks.map((t) => (
              <text key={t.label} className={styles.tick} x={left - 10} y={Y(t.value) + 4} textAnchor="end">{t.label}</text>
            ))}
            {categories.map((c, i) =>
              phone && i % 2 && i !== shown ? null : (
                <text key={i} className={clsx(styles.tick, i === shown && styles.on)} x={cx(i)} y={HEIGHT - 4} textAnchor="middle">{c}</text>
              ),
            )}
            {/* keyed on the data, so a new period draws itself in again instead of snapping */}
            <g key={drawKey} className={styles.lines}>
              {path2 && !ghost ? (
                <>
                  <path fill={`url(#${id}s)`} mask={`url(#${id}m)`} d={`${path2}L${f(end2)},${BASE}L${f(left)},${BASE}Z`} />
                  <path className={styles.second} d={path2} />
                </>
              ) : null}
              <path className={styles.first} d={path1} />
            </g>
            <g key={drawKey} className={styles.marks}>
              {pinned && has(first) ? <line className={styles.guide} x1={px} x2={px} y1={y1} y2={BASE} /> : null}
              {pinned && drawn2 ? <circle className={styles.mark2} cx={px} cy={Y(second.values[shown])} r={5} /> : null}
              {pinned && has(first) ? <circle className={styles.mark1} cx={px} cy={y1} r={5.5} /> : null}
              {now !== null ? <circle className={styles.now} cx={cx(now)} cy={Y(second.values[now])} r={5} /> : null}
            </g>
          </>
        ) : null}
      </svg>
      {ghost ? <span className={styles.flat}>{flatNote}</span> : null}
      {pinned && categories.length > 0 ? (
        <ChartTip
          tone={tone === 'hero' ? 'light' : 'card'}
          x={side === 'left' ? Math.max(px, left + TIP_W + 12) : px}
          y={Math.min(BASE - TIP_HALF_H, Math.max(TIP_HALF_H + 4, y1))}
          side={side}
          say={byKey ? `${title(shown)}: ${told.map((s) => `${s.name} ${format(s.values[shown])}`).join(', ')}` : undefined}
        >
          <span className={styles.tipBody}>
            <b>{title(shown)}</b>
            {told.map((s) => (
              <span key={s.name} className={clsx(styles.row, s === first ? styles.rowFirst : styles.rowSecond)}>
                <i aria-hidden="true" />
                <span className={styles.name}>{s.name}</span> <b>{format(s.values[shown])}</b>
              </span>
            ))}
          </span>
        </ChartTip>
      ) : null}
    </div>
  )
}
