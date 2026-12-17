import { useId, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import clsx from 'clsx'
import { ChartTip } from './ChartTip'
import styles from './Donut.module.css'

export interface DonutPart {
  key: string
  /** Read in the tooltip, the legend and the chart's spoken label. */
  name: string
  value: number
  /** A CSS colour: a token such as `var(--cat-1)`. Follows the part, never its rank. */
  color: string
  /** The legend's name as a control (a drill button); `name` is shown when absent. */
  nameNode?: ReactNode
  /** One quiet line under the legend row. */
  sub?: string
}

export interface DonutProps {
  label: string
  /** Parts of one whole, in a fixed order; at most six. A zero part keeps its legend row and draws no arc. */
  parts: readonly DonutPart[]
  format: (value: number) => string
  /** The figure in the ring's middle (the whole), with a short caption under it. */
  center: string
  centerSub?: string
  /** Each legend row becomes a button that calls this with the part's key. */
  onOpen?: (key: string) => void
  /** The legend under the ring instead of beside it, for a narrow tile. */
  stack?: boolean
  /** The ring's width in px; the arcs and the gap scale with it. @default 156 */
  size?: number
}

const SIZE = 156
const R = 66 // a 12px ring inside the 156 box, scaled with `size`
const LEN = 2 * Math.PI * R
const GAP = 2 // px of surface between two arcs

const shareOf = (value: number, total: number) => (total > 0 ? `${Math.round((Math.max(0, value) / total) * 100)}%` : '—')

/** A ring split into the parts of one whole, with its legend beside it (under it where the card is narrow). Hover,
 *  touch or arrow keys pick a part: it stays bright, the rest dim, and a label reads its figure and share. */
export function Donut({ label, parts, format, center, centerSub, onOpen, stack = false, size = SIZE }: DonutProps) {
  const box = useRef<HTMLDivElement>(null)
  const sweep = useId().replace(/[^\w-]/g, '')
  const [hot, setHot] = useState<{ i: number; byKey: boolean } | null>(null)
  const total = parts.reduce((sum, p) => sum + Math.max(0, p.value), 0)
  const shown = parts.flatMap((p, i) => (p.value > 0 ? [i] : []))
  const several = shown.length > 1

  let at = 0
  const arcs = shown.map((i) => {
    const len = (parts[i].value / total) * LEN
    const arc = { i, start: at, len: several ? Math.max(0.5, len - GAP) : LEN }
    at += len
    return arc
  })

  const pick = (i: number, byKey: boolean) => setHot({ i, byKey })
  const onPointer = (e: PointerEvent<SVGSVGElement>) => {
    const i = Number((e.target as SVGElement).dataset?.i)
    if (Number.isInteger(i) && hot?.i !== i) pick(i, false)
  }
  const p = hot ? parts[hot.i] : null
  const line = p ? `${format(p.value)} · ${shareOf(p.value, total)}` : ''
  const arc = hot ? arcs.find((a) => a.i === hot.i) : undefined
  // the label sits on the arc's middle, measured clockwise from twelve o'clock
  const mid = arc ? ((arc.start + arc.len / 2) / LEN) * 2 * Math.PI : 0
  const scale = size / SIZE
  const tipX = (SIZE / 2 + Math.sin(mid) * R) * scale
  const tipY = (SIZE / 2 - Math.cos(mid) * R) * scale

  return (
    <div className={clsx(styles.donut, stack && styles.stack, size >= 200 && styles.big)} style={{ '--donut': `${size}px` } as CSSProperties}>
      <div ref={box} className={styles.ringWrap}>
        <svg
          className={clsx(styles.ring, hot && styles.dimming)}
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          role="group"
          aria-label={`${label}: ${parts.map((x) => `${x.name} ${format(x.value)}`).join(', ')}. Left and right arrow keys read each part.`}
          tabIndex={0}
          onPointerMove={onPointer}
          onPointerDown={onPointer}
          onPointerLeave={(e) => { if (e.pointerType === 'mouse') setHot(null) }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') return setHot(null)
            const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
            if (!step || !shown.length) return
            e.preventDefault()
            const now = hot ? shown.indexOf(hot.i) : -1
            pick(shown[now < 0 ? 0 : Math.min(Math.max(now + step, 0), shown.length - 1)], true)
          }}
          onBlur={() => setHot(null)}
        >
          <circle className={styles.track} cx={SIZE / 2} cy={SIZE / 2} r={R} />
          {/* on load the parts sweep in clockwise from twelve o'clock */}
          <mask id={sweep}>
            <circle key={parts.map((x) => x.value).join(',')} className={styles.sweep} cx={SIZE / 2} cy={SIZE / 2} r={R} strokeDasharray={LEN} transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`} style={{ '--len': LEN } as CSSProperties} />
          </mask>
          <g mask={`url(#${sweep})`}>
          {arcs.map((a) => (
            <circle
              key={parts[a.i].key}
              data-i={a.i}
              className={clsx(styles.arc, hot?.i === a.i && styles.lit)}
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={R}
              stroke={parts[a.i].color}
              strokeDasharray={`${a.len} ${LEN - a.len}`}
              strokeDashoffset={LEN / 4 - a.start}
            />
          ))}
          </g>
        </svg>
        <span className={styles.center} aria-hidden="true">
          <b>{p ? shareOf(p.value, total) : center}</b>
          <span>{p ? p.name : centerSub}</span>
        </span>
        {p && arc ? (
          <ChartTip x={tipX} y={tipY} say={hot?.byKey ? `${p.name}: ${line}` : undefined}>
            <span className={styles.tip}><b>{p.name}</b><span>{line}</span></span>
          </ChartTip>
        ) : null}
      </div>
      <ul className={styles.legend}>
        {parts.map((part, i) => {
          const body = (
            <>
              <i className={styles.swatch} style={{ background: part.color }} aria-hidden="true" />
              <span className={styles.name}>{onOpen ? part.name : part.nameNode ?? part.name}</span>
              <b>{format(part.value)}</b>
              <span className={styles.share}>{shareOf(part.value, total)}</span>
              {part.sub ? <em className={styles.sub}>{part.sub}</em> : null}
            </>
          )
          return (
            <li key={part.key} className={clsx(hot?.i === i && styles.lit)} onPointerEnter={() => pick(i, false)} onPointerLeave={() => setHot(null)}>
              {onOpen ? <button type="button" className={styles.row} onClick={() => onOpen(part.key)}>{body}</button> : <span className={styles.row}>{body}</span>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
