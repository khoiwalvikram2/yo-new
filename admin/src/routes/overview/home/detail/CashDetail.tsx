import { IconChartBar } from '@tabler/icons-react'
import { BarList } from '@/ui/charts/BarList'
import { EmptyState } from '@/ui/components/EmptyState'
import { count, plural } from '../../components/insightFormat'
import { val, type PacePoint } from '../paceModel'
import { ChangeLine, Figures, Hero, ListState, Note, Row, Rows, Section, SlotChart } from './detailShared'
import { pct, perSlot, previousPoint, quietToday, runningTotal, sentence, timeOf, useDrill, useMoneyWords, type DetailCtx } from './detailModel'

const net = (p: PacePoint | undefined) => {
  const d = val(p?.deposits)
  const w = val(p?.withdrawals)
  return d === null || w === null ? null : d - w
}

/** Net deposits: the two figures and what the difference means. */
function NetDetail({ ctx }: { ctx: DetailCtx }) {
  const { money } = useMoneyWords()
  const totals = ctx.data.pace.data!.current.totals
  const cur = net(totals)
  const prev = net(previousPoint(ctx))
  const quiet = quietToday(ctx, [totals.deposits, totals.withdrawals])
  const show = (v: number | null) => (v === null ? '—' : money(v))
  return (
    <>
      {quiet ? (
        <Hero value={money(0)} muted>{`${ctx.words.prev}: ${show(prev)}`}</Hero>
      ) : (
        <Hero value={show(cur)}><ChangeLine cur={cur} prev={prev} vs={ctx.words.vs} format={(v) => money(v)} /></Hero>
      )}
      <Figures items={[{ label: 'Deposits', value: show(val(totals.deposits)) }, { label: 'Withdrawals', value: show(val(totals.withdrawals)) }]} />
      <Note>Deposits minus withdrawals paid: the money that stayed with the house. It is not the same as revenue.</Note>
    </>
  )
}

/** Deposits or withdrawals (mockup BUILD.cash): value and change, count, average, first deposits or what still waits,
 *  the period slot by slot, the split by method and the largest few. */
function FlowDetail({ ctx, dep }: { ctx: DetailCtx; dep: boolean }) {
  const { money, compact, drill: drillMoney } = useMoneyWords()
  const pace = ctx.data.pace.data!
  const key = dep ? 'deposits' : 'withdrawals'
  const totals = pace.current.totals
  const cur = val(totals[key])
  const prev = val(previousPoint(ctx)?.[key])
  const n = dep ? totals.depositCount : totals.withdrawalCount
  const noun = dep ? 'deposit' : 'withdrawal'
  const quiet = quietToday(ctx, [cur])
  const methods = useDrill(ctx, dep ? 'deposit_methods' : 'withdrawal_methods', null, 10, quiet)
  const largest = useDrill(ctx, key, 'largest', 5, quiet)
  const ops = ctx.data.ops.data

  if (quiet) {
    return (
      <>
        <Hero value={money(0)} muted>{`${ctx.words.prev}: ${prev === null ? '—' : money(prev)}`}</Hero>
        <EmptyState inset="none" icon={<IconChartBar size={20} stroke={1.75} />} title={`No ${key} yet today`} />
      </>
    )
  }

  const methodRows = (methods.d?.rows ?? []).map((row) => {
    const amount = Number(methods.cell(row, 'amount'))
    const times = Number(methods.cell(row, 'count'))
    const method = methods.cell(row, 'method') ?? 'Unknown'
    return { key: method, label: sentence(method), value: amount, sub: `${plural(times, noun)}${cur ? ` · ${pct((amount / cur) * 100)}` : ''}` }
  })
  const waiting = ops && !dep ? ops.pendingWithdrawalRequests : null
  const series = (points: readonly PacePoint[]) => runningTotal(points.map((p) => val(p[key]) ?? 0))

  return (
    <>
      <Hero value={cur === null ? '—' : money(cur)}>
        <ChangeLine cur={cur} prev={prev} vs={ctx.words.vs} format={(v) => money(v)} />
      </Hero>
      <Figures
        items={[
          { label: 'Count', value: count(n) },
          cur !== null && n > 0 && { label: 'Average', value: money(cur / n) },
          dep && { label: 'First deposits', value: count(totals.firstDeposits) },
          waiting !== null && {
            label: 'Still waiting',
            value: `${count(waiting)}${ops?.pendingWithdrawalAmount != null && ctx.money ? ` · ${money(ops.pendingWithdrawalAmount)}` : ''}`,
          },
        ]}
      />
      <Section title={perSlot(ctx)}>
        <SlotChart ctx={ctx} label={`${dep ? 'Deposits' : 'Withdrawals'}, running total`} cur={series(pace.current.points)} prev={series(pace.previous.points)} format={(v) => money(v)} tick={compact} />
      </Section>
      <Section title="By method">
        <ListState loading={methods.loading} error={methods.error} empty={!!methods.d && !methodRows.length} emptyTitle="No methods to show" />
        {methodRows.length ? <BarList label={`${dep ? 'Deposits' : 'Withdrawals'} by method`} rows={methodRows} format={(v) => money(v)} /> : null}
      </Section>
      <Section title="Largest">
        <ListState loading={largest.loading} error={largest.error} empty={!!largest.d && !largest.d.rows.length} emptyTitle={`No ${key} to show`} />
        {largest.d?.rows.length ? (
          <Rows label={`Largest ${key}`}>
            {largest.d.rows.map((row) => {
              const method = largest.cell(row, 'method')
              return (
                <Row
                  key={row.id}
                  primary={largest.cell(row, 'username') ?? '—'}
                  amount={drillMoney(largest.cell(row, 'amount'), row.currency)}
                  secondary={[method ? sentence(method) : null, timeOf(largest.cell(row, 'at'))].filter(Boolean).join(' · ')}
                  onOpen={row.playerId !== null && !ctx.crossSite ? () => ctx.open(`player:${row.playerId}`) : undefined}
                />
              )
            })}
          </Rows>
        ) : null}
      </Section>
    </>
  )
}

export function CashDetail({ ctx, id }: { ctx: DetailCtx; id: 'dep' | 'wd' | 'net' }) {
  if (!ctx.data.pace.data) return <ListState loading={ctx.data.pace.loading} error={ctx.data.pace.error ?? true} empty={false} emptyTitle="" />
  return id === 'net' ? <NetDetail ctx={ctx} /> : <FlowDetail ctx={ctx} dep={id === 'dep'} />
}
