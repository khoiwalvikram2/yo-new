/* The details drawer's shared pieces (mockup drawer.js "pieces"): the headline figure and its change, the figures
   strip, a section, a row, a note, the per-slot chart and a list's loading, failed and empty states. A null (no money
   access) is left out, never shown as 0. */
import type { ReactNode } from 'react'
import clsx from 'clsx'
import { DEFAULT_ADMIN_TZ } from '@/shared/utils/date'
import { LineChart } from '@/ui/charts/LineChart'
import { EmptyState } from '@/ui/components/EmptyState'
import { Notice } from '@/ui/components/Notice'
import { Skeleton } from '@/ui/components/Skeleton'
import { yTicks } from '../homeModel'
import { sameTimeChange, slotLabels, val } from '../paceModel'
import { sparse } from '../blocks/parts'
import { pct, type DetailCtx } from './detailModel'
import styles from './detail.module.css'

export function Hero({ value, muted, children }: { value: ReactNode; muted?: boolean; children?: ReactNode }) {
  return (
    <div className={styles.hero}>
      <div className={clsx(styles.value, muted && styles.muted)}>{value}</div>
      {children ? <div className={styles.sub}>{children}</div> : null}
    </div>
  )
}

/** The change from the comparison: "+₹4,100 · +12.5% vs yesterday by 18:34"; no % when the earlier figure is 0. */
export function ChangeLine({ cur, prev, vs, format, points = false }: {
  cur: number | null | undefined
  prev: number | null | undefined
  vs: string
  format: (v: number) => string
  points?: boolean
}) {
  const c = sameTimeChange(cur, prev)
  if (!c) return null
  if (!val(cur) && !val(prev)) return <>None {vs.replace(/^vs /, '')} either</>
  const up = c.money >= 0
  const amount = points ? `${Math.abs(c.money).toFixed(1)} pts` : format(Math.abs(c.money))
  const share = c.pct !== null && !points ? ` · ${up ? '+' : '−'}${pct(Math.abs(c.pct))}` : ''
  return (
    <>
      <span className={up ? styles.pos : styles.neg}>{`${up ? '+' : '−'}${amount}${share}`}</span> {vs}
    </>
  )
}

export function Figures({ items }: { items: ({ label: string; value: ReactNode; sub?: ReactNode } | null | false | undefined)[] }) {
  const shown = items.filter((x): x is { label: string; value: ReactNode; sub?: ReactNode } => !!x)
  if (!shown.length) return null
  return (
    <dl className={styles.figs} style={{ ['--k' as string]: shown.length === 4 ? 2 : shown.length }}>
      {shown.map((f) => (
        <div key={f.label}>
          <dt className={styles.label}>{f.label}</dt>
          <dd className={styles.fig}>{f.value}</dd>
          {f.sub ? <dd className={styles.small}>{f.sub}</dd> : null}
        </div>
      ))}
    </dl>
  )
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.section} aria-label={title}>
      <h3>{title}</h3>
      {children}
    </section>
  )
}

export const Note = ({ children }: { children: ReactNode }) => <p className={styles.note}>{children}</p>

export interface RowProps {
  primary: ReactNode
  amount?: ReactNode
  secondary?: ReactNode
  aside?: ReactNode
  onOpen?: () => void
}

/** One list row: the name and its figure, under them one quiet line and its age or status; a button when it opens. */
export function Row({ primary, amount, secondary, aside, onOpen }: RowProps) {
  const body = (
    <>
      <span className={styles.p}>{primary}</span>
      <span className={styles.n}>{amount}</span>
      {secondary || aside ? (
        <>
          <span className={styles.s}>{secondary}</span>
          <span className={styles.ns}>{aside}</span>
        </>
      ) : null}
    </>
  )
  return (
    <li>
      {onOpen ? <button type="button" className={clsx(styles.row, styles.opens)} onClick={onOpen}>{body}</button> : <div className={styles.row}>{body}</div>}
    </li>
  )
}

export const Rows = ({ children, label }: { children: ReactNode; label: string }) => <ul className={styles.rows} aria-label={label}>{children}</ul>

/** The period slot by slot against the comparison (running totals for money and sums, as given for distinct counts). */
export function SlotChart({ ctx, label, cur, prev, format, tick }: {
  ctx: DetailCtx
  label: string
  cur: number[]
  prev: number[]
  format: (v: number) => string
  tick: (v: number) => string
}) {
  const pace = ctx.data.pace.data
  if (!pace) return null
  const { axis, names } = slotLabels(ctx.bucket, pace.current, DEFAULT_ADMIN_TZ)
  if (!axis.length) return null
  const nowIndex = cur.length ? Math.min(cur.length, axis.length) - 1 : undefined
  return (
    <>
      <LineChart
        label={label}
        tone="compare"
        categories={sparse(axis)}
        series={[{ name: ctx.words.prevName, values: prev.slice(0, axis.length) }, { name: ctx.words.cur, values: cur.slice(0, axis.length) }]}
        yTicks={yTicks([0, ...cur, ...prev], tick)}
        initial={nowIndex ?? axis.length - 1}
        nowIndex={nowIndex}
        format={format}
        title={(i) => names[i] ?? axis[i]}
      />
      <div className={styles.legend} aria-hidden="true">
        <span><i className={styles.swCur} />{ctx.words.cur}</span>
        <span><i className={styles.swPrev} />{ctx.words.prevName}</span>
      </div>
    </>
  )
}

/** A list's place while it loads, fails or is empty; null once it has rows. */
export function ListState({ loading, error, empty, emptyTitle, emptyText }: {
  loading: boolean
  error: unknown
  empty: boolean
  emptyTitle: string
  emptyText?: string
}) {
  if (loading) return <div aria-busy="true"><Skeleton height={36} lines={4} /></div>
  if (error) return <Notice tone="error">Could not load this list.</Notice>
  if (empty) return <EmptyState inset="none" title={emptyTitle} description={emptyText} />
  return null
}
