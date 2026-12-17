import { EmptyState } from '@/ui/components/EmptyState'
import { count } from '../../components/insightFormat'
import { periodWords } from '../paceModel'
import { ChangeLine, Figures, Hero, ListState, Note } from './detailShared'
import { useMoneyWords, type DetailCtx } from './detailModel'

/** One whitelabel in "All whitelabels" (mockup BUILD.wl): NGR and its change, GGR, turnover, active players and the
 *  withdrawals waiting; the footer's button switches the admin into it. Amounts are in the platform's base currency. */
export function WhitelabelDetail({ ctx, id }: { ctx: DetailCtx; id: string }) {
  const { money } = useMoneyWords()
  const part = ctx.data.whitelabels
  const w = part.data?.rows.find((r) => r.id === id)
  if (!part.data) return <ListState loading={part.loading} error={part.error ?? true} empty={false} emptyTitle="" />
  if (!w) return <EmptyState inset="none" title="Not in the list" description="This whitelabel could not be read for the period." />
  // ngrPrevious is the whole previous window, so a running Today is compared with all of yesterday.
  const vs = periodWords(ctx.preset, false, '').vs
  return (
    <>
      <Hero value={money(w.ngr)}>
        NGR · <ChangeLine cur={w.ngr} prev={w.ngrPrevious} vs={vs} format={(v) => money(v)} />
      </Hero>
      <Figures
        items={[
          { label: 'GGR', value: money(w.ggr) },
          { label: 'Turnover', value: money(w.turnover) },
          { label: 'Active players', value: count(w.activePlayers) },
          { label: 'Withdrawals waiting', value: w.pendingWithdrawals ? `${count(w.pendingWithdrawals)} · ${money(w.pendingWithdrawalAmount)}` : 'None' },
        ]}
      />
      <Note>{`The whole admin switches into ${w.name}. Switch back any time from the whitelabel menu in the sidebar.`}</Note>
    </>
  )
}
