import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { useApolloClient, useQuery } from '@apollo/client'
import { IconExternalLink } from '@tabler/icons-react'
import {
  QTECH_GAME_ROUNDS,
  QTECH_GAME_TRANSACTIONS,
  QTECH_PLAYER_NGR,
  QTECH_PLAYER_SERVICE_URL,
} from '@/lib/graphql/qtech'
import { QtechRoundHost } from '@/modules/qtech/QtechRoundLink'
import {
  QTECH_DEFAULT_WINDOW_NOTE,
  QTECH_PAGE_SIZE,
  isWebUrl,
  qtechCountLabel,
  qtechFailure,
  qtechPeriod,
  type QtechFailure,
  type QtechPage,
  type QtechPlayerNgr,
  type QtechRound,
  type QtechTransaction,
} from '@/modules/qtech/qtechModel'
import { useOpenQtechRound } from '@/modules/qtech/qtechRoundContext'
import { qtechRoundColumns, qtechTransactionColumns, type QtechTableContext } from '@/modules/qtech/qtechTables'
import qtech from '@/modules/qtech/Qtech.module.css'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { useFormatDate } from '@/shared/core/useFormatDate'
import { Button } from '@/ui/components/Button'
import { Card } from '@/ui/components/Card'
import { DataTable } from '@/ui/components/DataTable'
import { EmptyState } from '@/ui/components/EmptyState'
import { Notice } from '@/ui/components/Notice'
import { Stat } from '@/ui/components/Stat'
import { Tabs, type TabItem } from '@/ui/components/Tabs'
import { strokeFor } from '@/ui/components/icons'
import { tabId, tabPanelId } from '@/ui/components/tabIds'
import { toast } from '@/ui/components/toast'
import { resolveDateRange } from './playerBetsModel'

interface QTechTabProps { playerId: string; dateRange: string; dateFrom: string | null; dateTo: string | null }

type QtechView = 'rounds' | 'transactions' | 'ngr'

const VIEWS: readonly TabItem<QtechView>[] = [
  { value: 'rounds', label: 'Game Rounds' },
  { value: 'transactions', label: 'Transactions' },
  { value: 'ngr', label: 'NGR' },
]
const TAB_PREFIX = 'player-profile-qtech'

// QT is the record and it changes while the player plays, so nothing here is served from the cache.
const LIVE = { fetchPolicy: 'network-only', errorPolicy: 'all', notifyOnNetworkStatusChange: true } as const

/**
 * QT pages by cursor, so a list can only step forward and back. `scope` names what the cursors belong to (the
 * player and the period): when it changes, the walk starts again from the first page.
 */
function useCursorPages(scope: string) {
  const [state, setState] = useState<{ scope: string; trail: string[] }>({ scope, trail: [] })
  const trail = state.scope === scope ? state.trail : []
  const next = useCallback(
    (cursor: string) => setState((prev) => ({ scope, trail: [...(prev.scope === scope ? prev.trail : []), cursor] })),
    [scope],
  )
  const previous = useCallback(
    () => setState((prev) => ({ scope, trail: (prev.scope === scope ? prev.trail : []).slice(0, -1) })),
    [scope],
  )
  return { cursor: trail[trail.length - 1] ?? null, page: trail.length + 1, next, previous }
}

type CursorPages = ReturnType<typeof useCursorPages>

function Pager({ pages, nextCursor, loading }: { pages: CursorPages; nextCursor: string | null | undefined; loading: boolean }) {
  return (
    <div className={qtech.pager}>
      <span className={qtech.sub}>Page {pages.page}</span>
      <div className={qtech.pagerButtons}>
        <Button size="sm" aria-label="Previous page" disabled={pages.page === 1} onClick={pages.previous}>Previous</Button>
        {/* Held while a page loads: the cursor on screen belongs to the page being left. */}
        <Button size="sm" aria-label="Next page" disabled={!nextCursor || loading} onClick={() => { if (nextCursor) pages.next(nextCursor) }}>Next</Button>
      </div>
    </div>
  )
}

/** The Bets and Transactions tabs' neighbour: QT's own record of the player, inside the host of its round drawer. */
export function QTechTab(props: QTechTabProps) {
  return <QtechRoundHost><QTechTabContent {...props} /></QtechRoundHost>
}

function QTechTabContent({ playerId, dateRange, dateFrom, dateTo }: QTechTabProps) {
  const client = useApolloClient()
  const { formatAmount } = useCurrency()
  const { formatDate, formatTime } = useFormatDate()
  const openRound = useOpenQtechRound()
  const [view, setView] = useState<QtechView>('rounds')
  const [opening, setOpening] = useState(false)

  const period = useMemo(() => qtechPeriod(resolveDateRange(dateRange, dateFrom, dateTo)), [dateRange, dateFrom, dateTo])
  const scope = `${playerId}|${period.dateFrom ?? ''}|${period.dateTo ?? ''}`
  const roundPages = useCursorPages(scope)
  const transactionPages = useCursorPages(scope)
  const window_ = { playerId, dateFrom: period.dateFrom, dateTo: period.dateTo }

  const rounds = useQuery<{ qtechGameRounds: QtechPage<QtechRound> }>(QTECH_GAME_ROUNDS, {
    ...LIVE, skip: view !== 'rounds', variables: { ...window_, pageSize: QTECH_PAGE_SIZE, cursor: roundPages.cursor },
  })
  const transactions = useQuery<{ qtechGameTransactions: QtechPage<QtechTransaction> }>(QTECH_GAME_TRANSACTIONS, {
    ...LIVE, skip: view !== 'transactions', variables: { ...window_, pageSize: QTECH_PAGE_SIZE, cursor: transactionPages.cursor },
  })
  const ngr = useQuery<{ qtechPlayerNgr: QtechPlayerNgr }>(QTECH_PLAYER_NGR, { ...LIVE, skip: view !== 'ngr', variables: window_ })

  const active = view === 'rounds' ? rounds : view === 'transactions' ? transactions : ngr
  const failure: QtechFailure | null = active.error ? qtechFailure(active.error) : null
  const retry = failure?.retry ? () => { void active.refetch().catch(() => undefined) } : undefined
  // Once any read says this server has no QT keys, every view would say the same.
  const notConfigured = [rounds.error, transactions.error, ngr.error].some((error) => error && qtechFailure(error).notConfigured)

  const tableContext = useMemo<QtechTableContext>(
    () => ({ formatAmount, formatDate, formatTime, onOpenRound: (roundId) => openRound?.({ playerId, roundId }) }),
    [formatAmount, formatDate, formatTime, openRound, playerId],
  )
  const roundColumns = useMemo(() => qtechRoundColumns(tableContext), [tableContext])
  const transactionColumns = useMemo(() => qtechTransactionColumns(tableContext), [tableContext])

  const openHistory = async () => {
    // The tab is opened on the click itself, so a popup blocker lets it through; QT's link goes in when it
    // arrives. The opener is cut first: QT's page must not be able to reach back into the admin.
    const tab = window.open('about:blank', '_blank')
    if (tab) tab.opener = null
    setOpening(true)
    try {
      const { data } = await client.query<{ qtechPlayerServiceUrl: { url: string } }>({
        query: QTECH_PLAYER_SERVICE_URL, variables: { playerId }, fetchPolicy: 'network-only',
      })
      const url = data?.qtechPlayerServiceUrl?.url
      if (!isWebUrl(url)) throw new Error('QTech returned no link to open.')
      if (tab && !tab.closed) tab.location.replace(url as string)
      else window.open(url as string, '_blank', 'noopener,noreferrer')
    } catch (error) {
      tab?.close()
      toast({ title: 'QTech history', message: qtechFailure(error as { message?: string }).message, tone: 'error' })
    } finally {
      setOpening(false)
    }
  }

  // The page being left stays on screen (marked busy) while the next one loads, so the card keeps its height.
  const roundsPage = rounds.data?.qtechGameRounds ?? rounds.previousData?.qtechGameRounds
  const transactionsPage = transactions.data?.qtechGameTransactions ?? transactions.previousData?.qtechGameTransactions
  const state = failure ? 'error' : active.loading ? 'loading' : 'ready'
  const sub = notConfigured || failure ? undefined
    : view === 'rounds' ? (roundsPage ? qtechCountLabel(roundsPage.totalCount, 'round') : undefined)
    : view === 'transactions' ? (transactionsPage ? qtechCountLabel(transactionsPage.totalCount, 'transaction') : undefined)
    : undefined

  let body: ReactNode
  if (notConfigured) {
    body = (
      <Notice tone="warn" title="QTech is not set up on this server">
        The QTech reporting keys are missing on the admin server, so QTech's records cannot be read here.
      </Notice>
    )
  } else if (view === 'rounds') {
    body = (
      <>
        <DataTable
          label="QTech game rounds" columns={roundColumns} rows={roundsPage?.items ?? []} rowKey={(row) => row.roundId}
          width="wide" state={state} error={failure?.message} onRetry={retry} pagination={false}
          empty={<EmptyState title="QTech holds no rounds for this player in this period" />}
        />
        {!failure && <Pager pages={roundPages} nextCursor={rounds.data?.qtechGameRounds.nextCursor} loading={rounds.loading} />}
      </>
    )
  } else if (view === 'transactions') {
    body = (
      <>
        <DataTable
          label="QTech transactions" columns={transactionColumns} rows={transactionsPage?.items ?? []} rowKey={(row) => row.id}
          width="wide" state={state} error={failure?.message} onRetry={retry} pagination={false}
          empty={<EmptyState title="QTech holds no transactions for this player in this period" />}
        />
        {!failure && <Pager pages={transactionPages} nextCursor={transactions.data?.qtechGameTransactions.nextCursor} loading={transactions.loading} />}
      </>
    )
  } else {
    // A refetch keeps the figures on screen instead of blanking the cards.
    body = <NgrView ngr={ngr.data?.qtechPlayerNgr ?? ngr.previousData?.qtechPlayerNgr} failure={failure} onRetry={retry} />
  }

  return (
    <div className={qtech.stack}>
      {period.defaulted && !notConfigured ? <p className={qtech.quiet}>{QTECH_DEFAULT_WINDOW_NOTE}</p> : null}
      <Card
        title="QTech records"
        sub={sub}
        body={notConfigured || view === 'ngr' ? 'padded' : 'table'}
        tools={(
          <>
            <Tabs label="QTech views" idPrefix={TAB_PREFIX} items={VIEWS} value={view} onChange={setView} />
            <Button
              size="sm"
              icon={<IconExternalLink size={15} stroke={strokeFor(15)} />}
              loading={opening}
              disabled={notConfigured}
              onClick={() => void openHistory()}
            >
              Open QTech history page
            </Button>
          </>
        )}
      >
        <div role="tabpanel" id={tabPanelId(TAB_PREFIX, view)} aria-labelledby={tabId(TAB_PREFIX, view)}>{body}</div>
      </Card>
    </div>
  )
}

function NgrView({ ngr, failure, onRetry }: {
  ngr: QtechPlayerNgr | undefined
  failure: QtechFailure | null
  onRetry: (() => void) | undefined
}) {
  const { formatAmount } = useCurrency()
  const { formatDate, formatTime } = useFormatDate()
  if (failure) {
    return (
      <Notice tone="error" title="QTech NGR could not be loaded" action={onRetry ? <Button size="sm" onClick={onRetry}>Retry</Button> : undefined}>
        {failure.message}
      </Notice>
    )
  }
  const when = (value: string) => `${formatDate(value, 'dd MMM yyyy')}, ${formatTime(value, 'HH:mm')}`
  if (ngr && !ngr.hasActivity) {
    return (
      <EmptyState
        title="QTech holds no play for this player in this period"
        description={`${when(ngr.from)} to ${when(ngr.to)}`}
        inset="none"
      />
    )
  }
  const currency = ngr?.currency || undefined
  const money = (value: number | undefined) => (value == null ? '—' : formatAmount(value, currency))
  const count = (value: number | undefined) => (value == null ? '—' : value.toLocaleString())
  // Waiting cards keep their line boxes (Stat loading), so nothing moves when the figures land.
  const pending = !ngr
  return (
    <div className={qtech.stack}>
      <div className={qtech.metrics}>
        <Stat variant="bare" label="Total Bet" value={money(ngr?.totalBet)} loading={pending} />
        <Stat variant="bare" label="Total Payout" value={money(ngr?.totalPayout)} loading={pending} />
        <Stat variant="bare" label="Net Gaming Revenue" value={money(ngr?.totalNgr)} note="Bet less payout" loading={pending} />
        <Stat variant="bare" label="Rounds" value={count(ngr?.totalRounds)} loading={pending} />
        <Stat variant="bare" label="Games" value={count(ngr?.totalGames)} loading={pending} />
      </div>
      {/* The window QT read, in the site's time zone: the period above, or the default when none is chosen. */}
      {ngr ? <p className={qtech.quiet}>Period read: <span>{when(ngr.from)} to {when(ngr.to)}</span></p> : null}
    </div>
  )
}
