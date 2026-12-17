import { useModuleOn } from '@/shared/core/moduleAccessStore'
import { Skeleton } from '@/ui/components/Skeleton'
import { hold, quiet, sameTimeChange, val, type Change, type PacePoint } from '../paceModel'
import { useOverview } from '../overviewContext'
import type { DetailKey } from '../detail/detailKeys'
import type { DashIconKey } from '@/ui/duotone/meanings'
import { Delta, Fig, PrevLine, type Kind } from './parts'
import s from './blocks.module.css'

/** Bonus GGR: the GGR of bonus-wallet bets, which NGR leaves out (GGR − NGR). */
const bonus = (p: PacePoint) => {
  const g = val(p.ggr)
  const n = val(p.ngr)
  return g === null || n === null ? null : g - n
}

/** Beside the hero: GGR, turnover, hold and bonus cost (≤ 4), each with its change; each opens its drawer. */
export function KpiStrip() {
  const { data, running, money } = useOverview()
  const bonusesOn = useModuleOn('bonuses')
  const pace = data.pace.data
  if (!pace) {
    return (
      <div className={s.strip} aria-busy={data.pace.loading || undefined}>
        {data.pace.loading ? <Skeleton width="full" height={200} radius="card" /> : null}
      </div>
    )
  }
  const cur = pace.current.totals
  const same = pace.previousSameTime
  const hushed = running && quiet(cur, ['turnover', 'ggr', 'bets'])
  const items: { label: string; icon: DashIconKey; open: DetailKey; now: number | null; then: number | null; kind: Kind }[] = [
    { label: 'GGR', icon: 'ggr', open: 'metric:ggr', now: val(cur.ggr), then: val(same.ggr), kind: 'money' },
    { label: 'Turnover', icon: 'turnover', open: 'metric:turnover', now: val(cur.turnover), then: val(same.turnover), kind: 'money' },
    { label: 'Hold', icon: 'hold', open: 'metric:hold', now: hold(cur.ggr, cur.turnover), then: hold(same.ggr, same.turnover), kind: 'pts' },
  ]
  if (bonusesOn) items.push({ label: 'Bonus GGR', icon: 'bonus', open: 'metric:bonus', now: bonus(cur), then: bonus(same), kind: 'money' })
  const show = (v: number | null, kind: Kind) => (v === null ? '—' : kind === 'pts' ? `${v.toFixed(1)}%` : money(v))
  const change = (now: number | null, then: number | null, kind: Kind): Change | null =>
    kind === 'pts' ? (now === null || then === null ? null : { money: now - then, pct: null }) : sameTimeChange(now, then)

  return (
    <div className={s.strip} role="group" aria-label="Revenue figures">
      {items.map((it) => (
        <Fig
          key={it.label}
          label={it.label}
          icon={it.icon}
          watermark
          value={hushed ? show(it.kind === 'pts' ? null : 0, it.kind) : show(it.now, it.kind)}
          muted={hushed}
          sub={hushed ? <PrevLine value={show(it.then, it.kind)} /> : <Delta change={change(it.now, it.then, it.kind)} kind={it.kind} />}
          open={it.open}
        />
      ))}
    </div>
  )
}
