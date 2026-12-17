import { useRef, useState, type PointerEvent, type ReactNode } from 'react'
import clsx from 'clsx'
import { ChartTip } from '@/ui/charts/ChartTip'
import { clamp } from '@/ui/charts/useWidth'
import { Skeleton } from '@/ui/components/Skeleton'
import { DuoIcon } from '@/ui/duotone/DuoIcon'
import { Watermark } from '@/ui/duotone/Watermark'
import { DASH_ICON, type DashIconKey } from '@/ui/duotone/meanings'
import { DrillButton } from '../DrilldownDialog'
import { useDrilldown, type DrillRequest } from '../drilldownContext'
import { fillOf, shareText } from './bentoModel'
import s from './bento.module.css'

/* The pieces every Bento tile is made of (the owner's mockup of 2026-12-16, vers.js v3): the tile, its big figure,
   a fill bar, a stacked share bar with its legend, and a ranked row. The heatmap is in Heat.tsx. */

/** Columns of 12 (w3, w6, w12 a whole row) and h2 for two rows tall. */
export type TileSize = 'w3' | 'w6' | 'w12' | 'w3h2' | 'w6h2'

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
  return <span className={s.bar} aria-hidden="true"><i key={`${part}/${whole}`} style={{ width: `${fillOf(part, whole)}%` }} /></span>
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

/** One bar split into its parts; `legend` lists each part's count and share, so no part rests on colour alone.
 *  With a legend the bar reads out: pointer, touch or the arrow keys pick a part (its legend row too), the others dim
 *  and a label gives its count and share. Without one it is a picture inside a tile that opens as a whole. */
export function Stack({ label, parts, small, legend }: { label: string; parts: readonly Part[]; small?: boolean; legend?: boolean }) {
  const box = useRef<HTMLSpanElement>(null)
  const [hot, setHot] = useState<{ i: number; x: number | null; byKey: boolean } | null>(null)
  const total = parts.reduce((sum, p) => sum + Math.max(0, p.value), 0)
  const named = parts.map((p) => `${p.label} ${p.value.toLocaleString('en-IN')}`).join(', ')
  const shown = parts.flatMap((p, i) => (p.value > 0 ? [i] : []))

  if (!legend) {
    return (
      <span className={clsx(s.stack, small && s.small)} role="img" aria-label={`${label}: ${named}`}>
        {shown.map((i) => (
          <i key={parts[i].label} className={s[parts[i].tone]} style={{ flexGrow: parts[i].value }} title={`${parts[i].label}: ${parts[i].value.toLocaleString('en-IN')}`} />
        ))}
      </span>
    )
  }

  const pick = (i: number, byKey: boolean) => {
    const wrap = box.current
    const seg = wrap?.querySelector<HTMLElement>(`[data-i="${i}"]`)
    if (!wrap || !seg) return setHot({ i, x: null, byKey })
    const a = wrap.getBoundingClientRect()
    const b = seg.getBoundingClientRect()
    // shortcut: keeps a ~150px label inside the tile by its usual width; measure it if labels grow long.
    setHot({ i, byKey, x: clamp(b.left - a.left + b.width / 2, 75, Math.max(75, a.width - 75)) })
  }
  const onPointer = (e: PointerEvent<HTMLSpanElement>) => {
    const i = Number((e.target as HTMLElement).dataset.i)
    if (Number.isInteger(i) && hot?.i !== i) pick(i, false)
  }
  const p = hot ? parts[hot.i] : null
  const line = p ? `${p.value.toLocaleString('en-IN')} · ${shareText(Math.max(0, p.value), total)}` : ''

  return (
    <>
      <span className={s.stackWrap}>
        <span
          ref={box}
          className={clsx(s.stack, small && s.small, hot && s.dimming)}
          role="group"
          aria-label={`${label}: ${named}. Left and right arrow keys read each part.`}
          tabIndex={0}
          onPointerMove={onPointer}
          onPointerDown={onPointer}
          onPointerLeave={(e) => { if (e.pointerType === 'mouse') setHot(null) }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') return setHot(null)
            const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
            if (!step || !shown.length) return
            e.preventDefault()
            const at = hot ? shown.indexOf(hot.i) : -1
            pick(shown[at < 0 ? 0 : clamp(at + step, 0, shown.length - 1)], true)
          }}
          onBlur={() => setHot(null)}
        >
          {shown.map((i) => (
            <i key={parts[i].label} data-i={i} className={clsx(s[parts[i].tone], hot?.i === i && s.lit)} style={{ flexGrow: parts[i].value }} />
          ))}
        </span>
        {p && hot?.x != null ? (
          <ChartTip x={hot.x} y={0} say={hot.byKey ? `${p.label}: ${line}` : undefined}>
            <span className={s.tipBody}><b>{p.label}</b><span>{line}</span></span>
          </ChartTip>
        ) : null}
      </span>
      <ul className={s.legend}>
        {parts.map((part, i) => (
          <li key={part.label} className={clsx(hot?.i === i && s.lit)} onPointerEnter={() => pick(i, false)} onPointerLeave={() => setHot(null)}>
            <i className={clsx(s.swatch, s[part.tone])} aria-hidden="true" />
            {part.drill ? <DrillButton drill={{ title: part.label, ...part.drill }}>{part.label}</DrillButton> : part.label}
            <b>{part.value.toLocaleString('en-IN')}</b>
            <em>{shareText(Math.max(0, part.value), total)}</em>
          </li>
        ))}
      </ul>
    </>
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
