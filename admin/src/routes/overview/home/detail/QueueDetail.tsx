import clsx from 'clsx'
import { count, formatDuration } from '../../components/insightFormat'
import { QUEUES, type QueueId } from './detailHead'
import { Figures, ListState, Note, Row, Rows, Section } from './detailShared'
import { minutesSince, sentence, useDrill, useMoneyWords, type DetailCtx } from './detailModel'
import styles from './detail.module.css'

const SHOWN = 20
/** shortcut: one hour is "late" for every money queue (the mockup's 2 h yes, 41 min no); a per-queue usual wait would
 *  come from the API. The bet queues list only bets already past their limit, so each of those is late. */
const LATE_MINUTES = 60

/** What waits now, oldest first (mockup BUILD.queue): count, amount, oldest wait, then the items with their age. */
export function QueueDetail({ ctx, id }: { ctx: DetailCtx; id: QueueId }) {
  const q = QUEUES[id]
  const bets = q.kind === 'bets'
  // shortcut: the bets drill-down lists newest first, so up to 100 are read and the oldest of those shown; an order
  // argument on the drill would make it exact past 100 waiting.
  const drill = useDrill(ctx, q.kind, q.arg, bets ? 100 : SHOWN)
  const { drill: money, money: total } = useMoneyWords()
  const ops = ctx.data.ops.data
  const now = Date.now()
  const timeKey = bets ? 'placed' : id === 'pa' ? 'submitted' : 'requested'

  const rows = (drill.d?.rows ?? []).map((row) => {
    const at = drill.cell(row, timeKey)
    const waited = minutesSince(at, now)
    return { row, at, waited, late: bets || (waited ?? 0) > LATE_MINUTES }
  })
  rows.sort((a, b) => Date.parse(a.at ?? '') - Date.parse(b.at ?? ''))
  const shown = rows.slice(0, SHOWN)

  const waiting = ops
    ? { wd: ops.pendingWithdrawalRequests, dep: ops.pendingDepositRequests, pa: ops.pendingPayoutAccounts, sp: ops.staleSportsBets, ca: ops.stuckCasinoRounds, mt: ops.overdueMatkaBets }[id]
    : drill.d?.total
  const amount = id === 'wd' ? ops?.pendingWithdrawalAmount : id === 'dep' ? ops?.pendingDepositAmount : null
  const showAmount = ctx.money && ops?.money !== false && amount !== null && amount !== undefined
  const oldestAt = (id === 'wd' ? ops?.oldestPendingWithdrawalAt : id === 'dep' ? ops?.oldestPendingDepositAt : null) ?? rows[0]?.at
  const oldest = minutesSince(oldestAt, now)
  const oldestLate = oldest !== null && (bets || oldest > LATE_MINUTES)

  const secondary = (row: (typeof rows)[number]['row']) => {
    const c = (key: string) => drill.cell(row, key)
    if (bets) return c('detail')
    if (id === 'wd') return c('account') && sentence(c('account')!)
    const method = c('method')
    return [method ? sentence(method) : null, id === 'dep' ? c('reference') : c('account')].filter(Boolean).join(' · ')
  }

  return (
    <>
      <Figures
        items={[
          waiting !== undefined && { label: 'Waiting', value: count(waiting) },
          showAmount && { label: 'Amount', value: total(amount) },
          oldest !== null && { label: 'Oldest', value: <span className={clsx(oldestLate && styles.warn)}>{formatDuration(oldest)}</span> },
        ]}
      />
      <Section title={drill.d && drill.d.total > shown.length ? `Oldest ${shown.length} of ${count(drill.d.total)}` : 'Waiting now'}>
        <ListState loading={drill.loading} error={drill.error} empty={!!drill.d && !shown.length} emptyTitle="Nothing waiting" emptyText="All clear." />
        {shown.length ? (
          <Rows label={QUEUES[id].title}>
            {shown.map(({ row, waited, late }) => (
              <Row
                key={row.id}
                primary={drill.cell(row, 'username') ?? '—'}
                amount={ctx.money && id !== 'pa' ? money(drill.cell(row, bets ? 'stake' : 'amount'), row.currency) : null}
                secondary={secondary(row)}
                aside={waited !== null ? <span className={clsx(late && styles.warn)}>{formatDuration(waited)}</span> : null}
                onOpen={row.playerId !== null && !ctx.crossSite ? () => ctx.open(`player:${row.playerId}`) : undefined}
              />
            ))}
          </Rows>
        ) : null}
      </Section>
      {shown.some((r) => r.late) ? <Note>Yellow means it has waited longer than usual.</Note> : null}
    </>
  )
}
