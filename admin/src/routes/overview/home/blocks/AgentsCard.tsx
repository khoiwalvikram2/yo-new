import { IconUserShare } from '@tabler/icons-react'
import { BarList } from '@/ui/charts/BarList'
import { useOverview } from '../overviewContext'
import { useOpenDetail } from '../detail/DetailContext'
import { BlockCard, CardLink, EmptyBlock, Failed, Fig, glyph, productName } from './parts'
import s from './blocks.module.css'

/** Agents: the period's commission, the agent network, and the top agents by GGR; an agent opens its drawer. */
export function AgentsCard() {
  const { data, words, preset, money, count } = useOverview()
  const openDetail = useOpenDetail()
  const a = data.agents.data
  const link = <CardLink tab="agents">Agents tab</CardLink>
  if (!a) return <BlockCard title="Agents" busy={data.agents.loading} link={link}>{data.agents.loading ? null : <Failed />}</BlockCard>
  const top = a.leaderboard.filter((r) => r.ggr !== 0).sort((x, y) => y.ggr - x.ggr).slice(0, 5)
  return (
    <BlockCard title="Agents" link={link} split>
      <div className={s.figs}>
        <Fig label="Commission earned" value={money(a.commissionTotal)} muted={a.commissionTotal === 0} sub={<span className={s.ss}>{words.head}</span>} />
        <div className={s.figrow}>
          <Fig label="Active agents" value={count(a.network.active)} sub={<span className={s.ss}>Now</span>} />
          <Fig label="Their players" value={count(a.network.playersUnderAgents)} sub={<span className={s.ss}>Now</span>} />
        </div>
      </div>
      <div className={s.viz}>
        {top.length ? (
          <>
            <div className={s.vcap}>Top agents by GGR</div>
            <BarList
              label="Top agents by GGR"
              rows={top.map((r) => ({ key: r.agentId, label: r.username, value: r.ggr, sub: `${productName(r.scheme.toLowerCase())} agent · ${count(r.activePlayers)} active players` }))}
              format={money}
              onOpen={(id) => openDetail(`agent:${id}`)}
            />
          </>
        ) : (
          <EmptyBlock icon={glyph(IconUserShare)} title={preset === 'today' ? 'No agent turnover yet today' : 'No agent turnover in this period'} />
        )}
      </div>
    </BlockCard>
  )
}
