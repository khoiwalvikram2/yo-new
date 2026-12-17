import { count, plural } from '../../components/insightFormat'
import { Figures, Hero, ListState, Row, Rows, Section } from './detailShared'
import { useDrill, useMoneyWords, type DetailCtx } from './detailModel'

/** One agent (mockup BUILD.agent): GGR from their players in the period, players, active, turnover and commission
 *  from the Agents answer, and their top players (most staked first). */
export function AgentDetail({ ctx, id }: { ctx: DetailCtx; id: string }) {
  const { money, drill: drillMoney } = useMoneyWords()
  const a = ctx.data.agents.data?.leaderboard.find((r) => r.agentId === id)
  const drill = useDrill(ctx, 'agent_players', id, 5)
  return (
    <>
      {a && ctx.money ? <Hero value={money(a.ggr)}>{`GGR from their players · ${ctx.words.cur}`}</Hero> : null}
      {a ? (
        <Figures
          items={[
            { label: 'Players', value: count(a.players) },
            { label: 'Active', value: count(a.activePlayers) },
            ctx.money && { label: 'Turnover', value: money(a.turnover) },
            ctx.money && { label: 'Commission', value: money(a.commission) },
          ]}
        />
      ) : null}
      <Section title="Their top players">
        <ListState loading={drill.loading} error={drill.error} empty={!!drill.d && !drill.d.rows.length} emptyTitle="No players yet" />
        {drill.d?.rows.length ? (
          <Rows label="Their top players">
            {drill.d.rows.map((row) => (
              <Row
                key={row.id}
                primary={drill.cell(row, 'username') ?? '—'}
                amount={ctx.money ? drillMoney(drill.cell(row, 'staked'), row.currency) : null}
                secondary={[plural(Number(drill.cell(row, 'bets') ?? 0), 'bet'), drill.cell(row, 'route')].filter(Boolean).join(' · ')}
                onOpen={row.playerId !== null && !ctx.crossSite ? () => ctx.open(`player:${row.playerId}`) : undefined}
              />
            ))}
          </Rows>
        ) : null}
      </Section>
    </>
  )
}
