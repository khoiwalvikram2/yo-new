import { useRef } from 'react'
import clsx from 'clsx'
import { IconButton } from '@/ui/components/IconButton'
import { LoadingState } from '@/ui/components/LoadingState'
import { Select } from '@/ui/components/Select'
import { StatusPill } from '@/ui/components/StatusPill'
import { RequestAmount } from '../components/queueCells'
import { formatWaiting, QUEUE_PAGE_SIZE, QUEUE_PAGE_SIZES, queuePage, waitingMinutes, waitLevel } from '../queueModel'
import styles from './queue.module.css'

/** One request as the list shows it: no icon (owner 2026-12-17). */
export interface QueueRowData {
  id: string
  name: string
  methodLine: string
  flags: readonly { label: string; warn?: boolean }[]
  amount: number
  currency: string
  createdAt: string
  status: string
  statusLabel: string
  /** Still waiting for a reviewer: shows how long, else the status pill. */
  waiting: boolean
}

/** How long it has waited: plain under an hour, amber with a dot over an hour, red over a day. */
export function WaitChip({ createdAt, now }: { createdAt: string; now: number }) {
  const minutes = waitingMinutes(createdAt, now)
  const level = waitLevel(minutes)
  const title = level === 'ok' ? 'Inside the hour' : level === 'late' ? 'Over an hour' : 'Over a day'
  return (
    <span className={clsx(styles.wait, level !== 'ok' && styles[level])} title={title}>
      {level !== 'ok' ? <i aria-hidden="true" /> : null}
      {formatWaiting(minutes)}
    </span>
  )
}

export function QueueRow({ row, current, now, onSelect }: { row: QueueRowData; current: boolean; now: number; onSelect: (id: string) => void }) {
  return (
    <button type="button" className={styles.row} aria-current={current ? 'true' : undefined} onClick={() => onSelect(row.id)}>
      <span className={styles.main}>
        <span className={styles.name}>{row.name}</span>
        <span className={styles.method}>{row.methodLine}</span>
        {row.flags.length ? (
          <span className={styles.flags}>
            {row.flags.map((flag) => <span key={flag.label} className={clsx(styles.flag, flag.warn && styles.warn)}>{flag.label}</span>)}
          </span>
        ) : null}
      </span>
      <span className={styles.side}>
        <b className={styles.amount}><RequestAmount amount={row.amount} currency={row.currency} /></b>
        {row.waiting ? <WaitChip createdAt={row.createdAt} now={now} /> : <StatusPill status={row.status} icon={null}>{row.statusLabel}</StatusPill>}
      </span>
    </button>
  )
}

export interface QueuePaging {
  total: number
  page: number
  pageSize: number
  onPage: (page: number) => void
  onPageSize: (pageSize: number) => void
}

const SIZE_OPTIONS = QUEUE_PAGE_SIZES.map((size) => ({ value: String(size), label: `${size} / page` }))

/** The list's head (pay.js pager()): the range, the page size once there is more than one page of 20, and ‹ n / m ›.
 *  It sticks to the top while the page scrolls. */
export function QueuePager({ total, page, pageSize, onPage, onPageSize }: QueuePaging) {
  const at = queuePage(total, page, pageSize)
  return (
    <div className={styles.pager}>
      <span className={styles.range}>{at.range}</span>
      {total > QUEUE_PAGE_SIZE ? (
        <Select className={styles.pageSize} label="Rows per page" hideLabel size="sm" value={String(pageSize)} options={SIZE_OPTIONS}
          onChange={(value) => onPageSize(Number(value))} />
      ) : null}
      {at.pages > 1 ? (
        <span className={styles.nav}>
          <IconButton size="sm" label="Previous page" icon="‹" disabled={!at.hasPrev} onClick={() => onPage(page - 1)} />
          <b>{page} / {at.pages}</b>
          <IconButton size="sm" label="Next page" icon="›" disabled={!at.hasNext} onClick={() => onPage(page + 1)} />
        </span>
      ) : null}
    </div>
  )
}

/** The empty list: the Pending tab reads "All clear"; another tab or filter "Nothing here". */
export function QueueEmpty({ pendingTab, plural }: { pendingTab: boolean; plural: string }) {
  return pendingTab ? (
    <div className={styles.empty} role="status"><b>All clear</b><span>No {plural} waiting.</span></div>
  ) : (
    <div className={styles.empty} role="status"><b>Nothing here</b><span>Pick another date or filter to see older requests.</span></div>
  )
}

/** The left card: the pager, the rows, and "Next n ›" at the end while there is a next page. */
export function QueueList({ rows, selectedId, now, loading, paging, onSelect, empty, label }: {
  rows: readonly QueueRowData[]
  selectedId: string | null
  now: number
  loading: boolean
  paging: QueuePaging
  onSelect: (id: string) => void
  empty: JSX.Element
  label: string
}) {
  const at = queuePage(paging.total, paging.page, paging.pageSize)
  const card = useRef<HTMLElement>(null)
  // A new page opens its first row; the list's top comes back into view when it has scrolled away.
  const go = (page: number) => {
    paging.onPage(page)
    const top = card.current?.getBoundingClientRect().top ?? 0
    if (top < 0) card.current?.scrollIntoView?.({ block: 'start' })
  }
  if (!rows.length) {
    return <section className={styles.card} aria-label={label}>{loading ? <LoadingState label="Loading requests" /> : empty}</section>
  }
  return (
    <section ref={card} className={clsx(styles.card, styles.list)} aria-label={label} aria-busy={loading || undefined}>
      <QueuePager {...paging} onPage={go} />
      {rows.map((row) => <QueueRow key={row.id} row={row} current={row.id === selectedId} now={now} onSelect={onSelect} />)}
      {at.hasNext ? (
        <button type="button" className={styles.more} onClick={() => go(paging.page + 1)}>Next {at.nextCount} ›</button>
      ) : null}
    </section>
  )
}
