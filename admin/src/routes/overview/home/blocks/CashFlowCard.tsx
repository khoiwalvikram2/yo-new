import { FlowBars } from '@/ui/charts/FlowBars'
import { quiet, sameTimeChange, val } from '../paceModel'
import { useOverview } from '../overviewContext'
import { useOpenDetail } from '../detail/DetailContext'
import { BlockCard, CardLink, Delta, Failed, Fig, Legend, PrevLine, useSlots } from './parts'
import { ROUTES } from '@/shared/core/constants'
import s from './blocks.module.css'

const nums = (a: readonly (number | null)[]) => a.map((v) => val(v) ?? 0)

/** Cash flow: deposits and withdrawals with their change, net deposits and first deposits, and money in above the line
 *  and out below it per hour or day. A quiet day draws the comparison's bars as ghosts. */
export function CashFlowCard() {
  const { data, words, running, preset, money, short, count } = useOverview()
  const openDetail = useOpenDetail()
  const { data: pace, loading } = data.pace
  const slots = useSlots(pace)
  const link = <CardLink to={ROUTES.PAYMENTS_DEPOSITS}>Deposits and withdrawals</CardLink>
  if (!pace || !slots) return <BlockCard title="Cash flow" icon="cash" busy={loading} link={link}>{loading ? null : <Failed />}</BlockCard>
  const cur = pace.current.totals
  const same = pace.previousSameTime
  const hushed = running && quiet(cur, ['deposits', 'withdrawals'])
  const dep = val(cur.deposits) ?? 0
  const wd = val(cur.withdrawals) ?? 0
  const net = dep - wd
  const src = hushed ? pace.previous.points : pace.current.points
  const unit = pace.bucket === 'HOUR' ? 'hour' : 'day'
  const axis = hushed ? slots.prev.axis : slots.cur.axis

  return (
    <BlockCard title="Cash flow" icon="cash" link={link} split>
      <div className={s.figs}>
        <div className={s.figrow}>
          <Fig label="Deposits" value={money(hushed ? 0 : dep)} muted={hushed} open="cash:dep"
            sub={hushed ? <PrevLine value={money(val(same.deposits) ?? 0)} /> : <Delta change={sameTimeChange(cur.deposits, same.deposits)} kind="money" />} />
          <Fig label="Withdrawals" value={money(hushed ? 0 : wd)} muted={hushed} open="cash:wd"
            sub={hushed ? <PrevLine value={money(val(same.withdrawals) ?? 0)} /> : <Delta change={sameTimeChange(cur.withdrawals, same.withdrawals)} kind="money" />} />
        </div>
        <div className={s.kvs}>
          <button type="button" className={s.kv} onClick={() => openDetail('cash:net')}>
            <span>Net deposits</span>
            <span className={hushed ? undefined : net >= 0 ? s.pos : s.neg}>{money(hushed ? 0 : net)}</span>
          </button>
          <button type="button" className={s.kv} onClick={() => openDetail('players:ftd')}>
            <span>First deposits</span>
            <span>{count(cur.firstDeposits)}</span>
          </button>
        </div>
      </div>
      <div className={s.viz}>
        <FlowBars
          label={`Deposits and withdrawals per ${unit}${hushed ? `, ${words.prevName.toLowerCase()}` : ''}. Left and right arrow keys read each ${unit}.`}
          categories={axis}
          up={nums(src.map((p) => p.deposits))}
          down={nums(src.map((p) => p.withdrawals))}
          names={hushed ? [`${words.prevName} in`, `${words.prevName} out`] : ['Deposits', 'Withdrawals']}
          format={money}
          tick={short}
          flatNote={hushed ? (preset === 'today' ? 'No money in or out yet today' : 'No money in or out yet') : undefined}
        />
        {hushed ? <Legend kind="ghost" a={`${words.prevName}: in above the line, out below`} /> : <Legend kind="bars" a="Deposits" b="Withdrawals" />}
      </div>
    </BlockCard>
  )
}
