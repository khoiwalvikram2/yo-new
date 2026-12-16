import { useId } from 'react'
import dayjs from 'dayjs'
import { DEFAULT_ADMIN_TZ } from '@/shared/utils/date'
import { useOverview } from '../overviewContext'
import { NeedsChips } from './NeedsChips'
import s from './blocks.module.css'

/** The Live zone: always now, whatever the period. Its heading carries the activity line (online, open bets and,
 *  with money access, money in and out in the last hour); under it the Needs-you-now chips. */
export function LiveStrip({ chips }: { chips: boolean }) {
  const { data, money, count } = useOverview()
  const id = useId()
  const ops = data.ops.data
  const rt = data.realtime.data
  const updated = rt?.at ? dayjs(rt.at).tz(DEFAULT_ADMIN_TZ).format('HH:mm') : null
  const moneyLine = rt?.money
    ? !rt.depositsLastHour && !rt.withdrawalsLastHour
      ? 'No money in or out, last hour'
      : <><b>{money(rt.depositsLastHour ?? 0)}</b> in · <b>{money(rt.withdrawalsLastHour ?? 0)}</b> out, last hour</>
    : null
  return (
    <section className={s.zone} aria-labelledby={id}>
      <div className={s.zhead}>
        <span className={s.dot} aria-hidden="true" />
        <h2 id={id}>Live</h2>
        {updated ? <span className={s.meta}>{`Updated ${updated} IST`}</span> : null}
        <span className={s.grow} />
        <span className={s.pulse}>
          {ops ? <span><b>{count(ops.onlineNow)}</b> online</span> : null}
          {rt ? <span><b>{count(rt.activeBets)}</b> open bets</span> : null}
          {moneyLine ? <span>{moneyLine}</span> : null}
        </span>
      </div>
      {chips ? <NeedsChips /> : null}
    </section>
  )
}
