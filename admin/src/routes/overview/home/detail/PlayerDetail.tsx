import { useQuery } from '@apollo/client'
import clsx from 'clsx'
import dayjs from 'dayjs'
import { DEFAULT_ADMIN_TZ } from '@/shared/utils/date'
import { Badge } from '@/ui/components/Badge'
import { StatusPill } from '@/ui/components/StatusPill'
import { count } from '../../components/insightFormat'
import { DASHBOARD_PLAYER_QUERY } from '../../graphql'
import { DETAIL_PLAYER_BETS_QUERY, DETAIL_PLAYER_PERIOD_QUERY } from './detailQueries'
import { Figures, ListState, Row, Rows, Section } from './detailShared'
import { sentence, useMoneyWords, type DetailCtx } from './detailModel'
import styles from './detail.module.css'

interface Profile {
  username: string | null
  status: string
  createdAt: string | null
  lastLogin: string | null
  kycStatus: string | null
  vipTierName: string | null
  wallet: { currency: string; balance: number } | null
}

interface Bet {
  id: string
  product: string
  status: string
  stake: number
  eventName: string | null
  marketName: string | null
  selectionName: string | null
  gameName: string | null
  vendorName: string | null
  matkaName: string | null
  bidType: string | null
  bidNumbers: string | null
}

const day = (iso: string | null, format: string) => (iso ? dayjs(iso).tz(DEFAULT_ADMIN_TZ).format(format) : null)

/** A short profile (mockup BUILD.player): status and tier, balance, the player's result and bets in the period, and
 *  their latest bets. Three small queries, so one the viewer may not read leaves the others standing. */
export function PlayerDetail({ ctx, id }: { ctx: DetailCtx; id: string }) {
  const { money } = useMoneyWords()
  const profileQ = useQuery(DASHBOARD_PLAYER_QUERY, { variables: { id }, errorPolicy: 'all' })
  const periodQ = useQuery(DETAIL_PLAYER_PERIOD_QUERY, { variables: { input: { playerId: id, ...ctx.dateRange } }, errorPolicy: 'all' })
  const betsQ = useQuery(DETAIL_PLAYER_BETS_QUERY, { variables: { playerId: id, filter: { limit: 4, offset: 0 } }, errorPolicy: 'all' })
  const p: Profile | undefined = profileQ.data?.playerProfile ?? undefined
  const kpis: { profitLoss: number; settledBetsCount: number; openBetsCount: number } | undefined = periodQ.data?.playerOverview?.kpis
  const bets: Bet[] = betsQ.data?.playerBets?.items ?? []

  if (!p) return <ListState loading={profileQ.loading} error={profileQ.error ?? true} empty={false} emptyTitle="" />
  const joined = day(p.createdAt, 'D MMM YYYY')
  const seen = day(p.lastLogin, 'D MMM, HH:mm')
  const net = kpis ? kpis.profitLoss : null
  const what = (b: Bet) => b.eventName ?? b.gameName ?? b.matkaName ?? sentence(b.product)
  const detail = (b: Bet) =>
    [sentence(b.product), b.marketName ?? b.vendorName ?? b.bidType, b.selectionName ?? b.bidNumbers].filter(Boolean).join(' · ')

  return (
    <>
      <div className={styles.person}>
        <span className={styles.avatar} aria-hidden="true">{(p.username ?? '?').slice(0, 2).toUpperCase()}</span>
        <div>
          <div className={styles.badges}>
            <StatusPill status={p.status}>{sentence(p.status)}</StatusPill>
            {p.vipTierName ? <Badge label={p.vipTierName} /> : null}
            {p.kycStatus ? <Badge label={`KYC ${p.kycStatus.toLowerCase().replace(/_/g, ' ')}`} /> : null}
          </div>
          {joined ? <div className={styles.sub}>{`Joined ${joined}${seen ? ` · last seen ${seen}` : ''}`}</div> : null}
        </div>
      </div>
      <Figures
        items={[
          ctx.money && p.wallet && { label: 'Balance', value: money(p.wallet.balance) },
          ctx.money && net !== null && {
            label: `Net, ${ctx.words.cur.toLowerCase()}`,
            value: <span className={clsx(net > 0 && styles.pos, net < 0 && styles.neg)}>{money(net, true)}</span>,
          },
          kpis && { label: 'Bets', value: count(kpis.settledBetsCount + kpis.openBetsCount) },
        ]}
      />
      <Section title="Recent bets">
        <ListState loading={betsQ.loading && !betsQ.data} error={betsQ.data ? undefined : betsQ.error} empty={!!betsQ.data && !bets.length} emptyTitle="No bets yet" />
        {bets.length ? (
          <Rows label="Recent bets">
            {bets.map((b) => (
              <Row
                key={b.id}
                primary={what(b)}
                amount={ctx.money ? money(b.stake) : null}
                secondary={detail(b)}
                aside={<StatusPill status={b.status}>{sentence(b.status)}</StatusPill>}
              />
            ))}
          </Rows>
        ) : null}
      </Section>
    </>
  )
}
