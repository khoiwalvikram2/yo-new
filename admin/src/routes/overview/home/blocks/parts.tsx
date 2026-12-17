/* The Overview's small shared pieces: a block's card, a clickable figure, a change line, a legend, a quiet line,
   an empty state and a card's link. */
import { useMemo, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import clsx from 'clsx'
import { IconArrowDown, IconArrowUp, IconChevronRight } from '@tabler/icons-react'
import { EmptyState } from '@/ui/components/EmptyState'
import { Skeleton } from '@/ui/components/Skeleton'
import { strokeFor } from '@/ui/components/icons'
import { DuoIcon } from '@/ui/duotone/DuoIcon'
import { DASH_ICON, type DashIconKey } from '@/ui/duotone/meanings'
import { Watermark } from '@/ui/duotone/Watermark'
import { DEFAULT_ADMIN_TZ } from '@/shared/utils/date'
import { slotLabels, type Change, type Pace } from '../paceModel'
import { useOverview, type DashboardTab } from '../overviewContext'
import { useOpenDetail } from '../detail/DetailContext'
import type { DetailKey } from '../detail/detailKeys'
import s from './blocks.module.css'

export type Kind = 'money' | 'count' | 'pts'

export const FAILED = 'Could not load these figures.'

/** "+₹2,000 · +12.4%", "−26", "+0.4 pts": the sign, the amount and, only when the earlier figure was not 0, a percent. */
export function changeText(c: Change, kind: Kind, money: (v: number) => string, count: (v: number) => string): string {
  const sign = c.money >= 0 ? '+' : '−'
  const amount = kind === 'money' ? money(Math.abs(c.money)) : kind === 'pts' ? `${Math.abs(c.money).toFixed(1)} pts` : count(Math.abs(c.money))
  const pct = c.pct !== null && kind !== 'pts' ? ` · ${sign}${Math.abs(c.pct).toFixed(1)}%` : ''
  return `${sign}${amount}${pct}`
}

/** A change on a light card: green up, red down, then what it is compared with. Nothing when there is no change to tell. */
export function Delta({ change, kind, vs }: { change: Change | null | undefined; kind: Kind; vs?: string }) {
  const { money, count } = useOverview()
  if (!change) return null
  if (change.money === 0) return <span className={s.ss}>{vs ? `No change ${vs}` : 'No change'}</span>
  return (
    <span className={s.ss}>
      <span className={change.money > 0 ? s.pos : s.neg}>{changeText(change, kind, money, count)}</span>
      {vs ? ` ${vs}` : null}
    </span>
  )
}

/** The hero's change: a mint (up) or red (down) chip on the dark card, then the comparison. */
export function HeroDelta({ change, vs }: { change: Change | null; vs: string }) {
  const { money, count } = useOverview()
  if (!change) return null
  const Arrow = change.money < 0 ? IconArrowDown : IconArrowUp
  return (
    <span className={s.heroDelta}>
      {change.money === 0 ? null : (
        <span className={clsx(s.chip, change.money < 0 && s.down)}>
          <Arrow size={12} stroke={strokeFor(12)} aria-hidden="true" />
          {changeText(change, 'money', money, count).slice(1)}
        </span>
      )}
      <span className={s.vs}>{change.money === 0 ? `No change ${vs}` : vs}</span>
    </span>
  )
}

/** A quiet figure's line: what the earlier window had by now ("Yesterday by 18:34: ₹29,400"). */
export function PrevLine({ value }: { value: string }) {
  const { words } = useOverview()
  return <span className={s.ss}>{`${words.prev}: ${value}`}</span>
}

/** A figure: its label (with an icon when given), the number and one line under it; a button that opens its drawer
 *  when `open` is given. A tile (`watermark`) also carries its icon big and faint in the corner. */
export function Fig({ label, value, sub, muted, open, size = 'big', icon, watermark }: {
  label: string
  value: ReactNode
  sub?: ReactNode
  muted?: boolean
  open?: DetailKey
  size?: 'big' | 'mini'
  icon?: DashIconKey
  watermark?: boolean
}) {
  const openDetail = useOpenDetail()
  const body = (
    <>
      {icon && watermark ? <Watermark name={DASH_ICON[icon]} /> : null}
      <span className={s.sl}>{icon ? <DuoIcon name={DASH_ICON[icon]} size={16} /> : null}{label}</span>
      <span className={clsx(size === 'big' ? s.sv : s.mv, muted && s.muted)}>{value}</span>
      {sub}
    </>
  )
  const cls = clsx(s.fig, size === 'mini' && s.mini)
  return open ? (
    <button type="button" className={clsx(cls, s.openable)} onClick={() => openDetail(open)}>{body}</button>
  ) : (
    <div className={cls}>{body}</div>
  )
}

/** A card's way out: a page link, or another dashboard tab. */
export function CardLink({ to, tab, children }: { to?: string; tab?: DashboardTab; children: string }) {
  const { goTab } = useOverview()
  const inner = (
    <>
      {children}
      <IconChevronRight size={14} stroke={strokeFor(14)} aria-hidden="true" />
    </>
  )
  if (to) return <Link className={s.link} to={to}>{inner}</Link>
  if (tab && goTab) return <button type="button" className={s.link} onClick={() => goTab(tab)}>{inner}</button>
  return null
}

/** One block: a head (its icon tile, title, an optional Live tag, a quiet meta, a control and a link) over its body. A
 *  body of two parts (figures, then a picture) lays them side by side when the card is wide. */
export function BlockCard({ title, icon, live, meta, right, link, busy, split, children }: {
  title: string
  icon?: DashIconKey
  live?: boolean
  meta?: string
  right?: ReactNode
  link?: ReactNode
  busy?: boolean
  split?: boolean
  children?: ReactNode
}) {
  return (
    <section className={s.card} aria-label={title} aria-busy={busy || undefined}>
      <div className={s.chead}>
        {icon ? <span className={s.hico}><DuoIcon name={DASH_ICON[icon]} size={18} /></span> : null}
        <h3>{title}</h3>
        {live ? <span className={s.ltag}><span className={s.dot} aria-hidden="true" />Live</span> : null}
        {meta ? <span className={s.meta}>{meta}</span> : null}
        <span className={s.grow} />
        {right}
        {link}
      </div>
      <div className={clsx(s.cbody, split && !busy && s.split)}>{busy ? <Skeleton width="full" height={160} radius="card" /> : children}</div>
    </section>
  )
}

/** A legend: the current series and its comparison as lines, money in and out as swatches, or a ghost swatch. */
export function Legend({ kind = 'line', a, b }: { kind?: 'line' | 'bars' | 'ghost'; a: string; b?: string }) {
  const [first, second] = { line: [s.swCur, s.swPrev], bars: [s.swIn, s.swOut], ghost: [s.swGhost, ''] }[kind]
  return (
    <div className={s.lgd}>
      <span><i className={first} aria-hidden="true" />{a}</span>
      {b ? <span><i className={second} aria-hidden="true" />{b}</span> : null}
    </div>
  )
}

/** A block with nothing to show: an icon tile, one line, and one line of real context. */
export function EmptyBlock({ icon, title, sub }: { icon: ReactNode; title: string; sub?: string }) {
  return <EmptyState className={s.empty} inset="none" icon={icon} title={title} description={sub} />
}

/** A part that could not be read says so in its place. */
export const Failed = () => <p className={s.note}>{FAILED}</p>

/** An empty state's icon, by its meaning. */
export const glyph = (icon: DashIconKey) => <DuoIcon name={DASH_ICON[icon]} size={22} />

/** "Sports" from "sports". */
export const productName = (p: string) => p.charAt(0).toUpperCase() + p.slice(1)

/** Every `step`-th name kept for an axis, the others blank, so a day of hours reads 00:00, 06:00, 12:00, 18:00. */
export const sparse = (names: readonly string[], step = Math.max(1, Math.ceil(names.length / 5))) =>
  // The last name only when it sits far enough from the one before, so "20:00" and "23:00" never touch.
  names.map((n, i) => (i % step === 0 || (i === names.length - 1 && (names.length - 1) % step >= step * 0.75) ? n : ''))

/** The slots' names of the period and of its comparison, for the axes and tooltips. */
export function useSlots(pace: Pace | undefined) {
  return useMemo(
    () => (pace ? { cur: slotLabels(pace.bucket, pace.current, DEFAULT_ADMIN_TZ), prev: slotLabels(pace.bucket, pace.previous, DEFAULT_ADMIN_TZ) } : null),
    [pace],
  )
}
