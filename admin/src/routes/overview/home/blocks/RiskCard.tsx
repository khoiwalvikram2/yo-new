import { IconShieldCheck } from '@tabler/icons-react'
import { BarList } from '@/ui/charts/BarList'
import { ROUTES } from '@/shared/core/constants'
import { useModulesOff } from '@/shared/core/moduleAccessStore'
import type { AdminModule } from '@/shared/core/adminModules'
import { useOverview } from '../overviewContext'
import { useOpenDetail } from '../detail/DetailContext'
import type { DetailKey } from '../detail/detailKeys'
import { BlockCard, CardLink, EmptyBlock, Failed, Fig, glyph, productName } from './parts'
import s from './blocks.module.css'

/** Live risk: the open liability now with its split by market, and the three events most at risk. Always now. */
export function RiskCard() {
  const { data, money, count } = useOverview()
  const openDetail = useOpenDetail()
  const off = useModulesOff()
  const insights = data.insights.data
  const markets = data.exposure.data?.markets ?? []
  const link = <CardLink to={ROUTES.REPORTING_EXPOSURE}>Exposure report</CardLink>
  if (!insights) return <BlockCard title="Live risk" live busy={data.insights.loading} link={link}>{data.insights.loading ? null : <Failed />}</BlockCard>
  // A product the whitelabel switched off leaves no event behind (owner, 2026-12-10).
  const events = insights.riskEvents.filter((e) => !off.includes(e.product as AdminModule)).slice(0, 3)
  if (!insights.openExposure && events.length === 0) {
    return (
      <BlockCard title="Live risk" live link={link}>
        <EmptyBlock icon={glyph(IconShieldCheck)} title="No open bets" sub="Nothing is at risk right now." />
      </BlockCard>
    )
  }
  const total = markets.reduce((a, m) => a + m.amount, 0)
  const split = total > 0 ? markets.slice(0, 3).map((m) => `${m.label} ${Math.round((m.amount / total) * 100)}%`).join(' · ') : undefined
  return (
    <BlockCard title="Live risk" live link={link} split>
      <div className={s.figs}>
        <Fig label="Open liability" value={money(insights.openExposure)} open="risk:all" sub={split ? <span className={s.ss}>{split}</span> : undefined} />
      </div>
      <div className={`${s.viz} ${s.vizTop}`}>
        <div className={s.vcap}>Biggest events at risk</div>
        {events.length ? (
          <BarList
            label="Biggest events at risk"
            rows={events.map((e) => ({
              key: e.key,
              label: e.label,
              value: e.exposure,
              sub: [productName(e.product), e.detail, `${count(e.bets)} ${e.bets === 1 ? 'bet' : 'bets'}`].filter(Boolean).join(' · '),
            }))}
            format={money}
            onOpen={(key) => openDetail(`event:${key}` as DetailKey)}
          />
        ) : (
          <p className={s.note}>No single event carries the risk.</p>
        )}
      </div>
    </BlockCard>
  )
}
