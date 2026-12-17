import type { CSSProperties } from 'react'
import clsx from 'clsx'
import { IconChevronRight } from '@tabler/icons-react'
import { Skeleton } from '@/ui/components/Skeleton'
import { strokeFor } from '@/ui/components/icons'
import { DuoIcon } from '@/ui/duotone/DuoIcon'
import { DASH_ICON } from '@/ui/duotone/meanings'
import { Watermark } from '@/ui/duotone/Watermark'
import { formatDuration, plural } from '../../components/insightFormat'
import { useOverview } from '../overviewContext'
import { useOpenDetail } from '../detail/DetailContext'
import { useIstNow } from '../useIstNow'
import type { Operations } from '../useOverviewData'
import s from './live.module.css'

type Chip = { k: 'wd' | 'dep' | 'pa' | 'sp' | 'ca' | 'mt'; label: string; v: number; amount?: number | null; sub: string; late?: boolean }

/** A request waiting longer than this is marked (yellow): it has waited longer than usual. */
const LATE_MINUTES = 60

function chips(o: Operations, allow: Record<Chip['k'], boolean>, now: number): Chip[] {
  const waited = (at: string | null) => (at ? (now - Date.parse(at)) / 60_000 : null)
  const oldest = (at: string | null) => {
    const mins = waited(at)
    return mins === null ? 'Waiting now' : `Oldest ${formatDuration(mins)}`
  }
  const list: Chip[] = [
    { k: 'wd', label: 'Withdrawals waiting', v: o.pendingWithdrawalRequests, amount: o.pendingWithdrawalAmount, sub: oldest(o.oldestPendingWithdrawalAt), late: (waited(o.oldestPendingWithdrawalAt) ?? 0) > LATE_MINUTES },
    { k: 'dep', label: 'Deposits waiting', v: o.pendingDepositRequests, amount: o.pendingDepositAmount, sub: oldest(o.oldestPendingDepositAt), late: (waited(o.oldestPendingDepositAt) ?? 0) > LATE_MINUTES },
    { k: 'pa', label: 'Payout accounts', v: o.pendingPayoutAccounts, sub: 'To approve' },
    { k: 'sp', label: 'Sports bets unsettled', v: o.staleSportsBets, sub: `Open over ${o.staleSportsHours} h · ${plural(o.staleSportsEvents, 'event')}`, late: true },
    { k: 'ca', label: 'Stuck casino rounds', v: o.stuckCasinoRounds, sub: `Open over ${o.casinoStuckMinutes} min` },
    { k: 'mt', label: 'Overdue Matka bets', v: o.overdueMatkaBets, sub: `Past their draw · ${plural(o.overdueMatkaMarkets, 'market')}` },
  ]
  return list.filter((c) => allow[c.k] && c.v > 0)
}

/** Needs you now: one chip per queue the viewer may act on that has something waiting; "All clear" when none has. */
export function NeedsChips() {
  const { data, gates, money, count } = useOverview()
  const openDetail = useOpenDetail()
  const now = useIstNow().valueOf()
  const { data: o, loading } = data.ops
  if (loading) return <Skeleton width="full" height={96} radius="card" />
  if (!o) return <p className={s.note}>Could not load the queues.</p>
  const items = chips(o, gates.chips, now)
  if (items.length === 0) {
    return (
      <div className={s.clear}>
        <span className={s.okTile} aria-hidden="true"><DuoIcon name={DASH_ICON.check} size={22} /></span>
        <div>
          <div className={s.et}>All clear</div>
          <div className={s.es}>Nothing waits on you. Queues are empty.</div>
        </div>
      </div>
    )
  }
  const columns = items.length >= 3 ? Math.min(items.length, 5) : 4
  return (
    <ul className={s.needs} style={{ '--n': columns } as CSSProperties} aria-label="Needs you now">
      {items.map((c) => (
        <li key={c.k}>
          <button type="button" className={clsx(s.need, c.late && s.late)} onClick={() => openDetail(`queue:${c.k}`)}>
            <Watermark name={DASH_ICON[c.k]} />
            <span className={s.l}>
              <DuoIcon name={DASH_ICON[c.k]} size={16} />
              {c.label}
              {c.late ? <span className={s.wdot} title="Waiting longer than usual" /> : null}
            </span>
            <span className={s.v}>
              {count(c.v)}
              {o.money && c.amount !== undefined && c.amount !== null ? <small>{money(c.amount)}</small> : null}
            </span>
            <span className={s.s}>{c.sub}</span>
            <span className={s.go} aria-hidden="true"><IconChevronRight size={16} stroke={strokeFor(16)} /></span>
          </button>
        </li>
      ))}
    </ul>
  )
}
