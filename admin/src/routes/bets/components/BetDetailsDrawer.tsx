import { useCallback, useState, type ReactNode, type RefObject } from 'react'
import { useMutation } from '@apollo/client'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { useModulesOff } from '@/shared/core/moduleAccessStore'
import { useFormatDate } from '@/shared/core/useFormatDate'
import { GMAG_ROUND_DETAIL } from '@/lib/graphql/casino'
import { QtechDetailLink } from '@/modules/qtech/QtechRoundLink'
import { isQtechBet } from '@/modules/qtech/qtechModel'
import { Button } from '@/ui/components/Button'
import { DescriptionList, type DescriptionListItem } from '@/ui/components/DescriptionList'
import { Drawer } from '@/ui/components/Drawer'
import { toast } from '@/ui/components/toast'
import { sentenceCase } from '@/routes/sports/pageText'
import {
  betDomainLabel,
  betModuleColumns,
  campaignDetailLines,
  canOpenRoundDetail,
  casinoDetailLines,
  matkaMultiplierLabel,
  matkaPL,
  roundDetailErrorMessage,
  roundDetailVariables,
  sportsDetailLines,
  sportsEventPath,
  sportsOddsLabel,
  type BetDetailLine,
  type BetItem,
  type CasinoBetItem,
} from '../betListModel'
import {
  AmountCell,
  Dash,
  MatkaResultCell,
  OutcomeText,
  PLCell,
  PlayerCell,
  SideBadge,
  SportsResultCell,
  StatusBadge,
  WalletBadge,
  type FormatAmount,
} from './BetCells'
import styles from '../BetListPage.module.css'

// antd's notification stayed 4.5 seconds; the kit toast keeps that timing.
const NOTIFICATION_DURATION_MS = 4500

const item = (term: string, value: ReactNode): DescriptionListItem => ({ key: term, term, value: value ?? <Dash /> })
const text = (value?: string | null) => value || <Dash />
const lineItems = (lines: readonly BetDetailLine[]) => lines.map(({ label, value }) => item(label, value))

/** What the bet's domain adds: the columns the table no longer shows, with the ones it does for context. */
function domainItems(row: BetItem, formatAmount: FormatAmount): DescriptionListItem[] {
  const money = (value: number | null | undefined) => <AmountCell value={value} currency={row.currency} formatAmount={formatAmount} />
  if (row.__typename === 'SportsBet') {
    return [
      item('Event', text(sportsEventPath(row))),
      item('Market', text(row.marketName)),
      item('Selection', text(row.selectionName)),
      item('Side', <SideBadge side={row.side} />),
      item('Odds', sportsOddsLabel(row, true) ?? <Dash />),
      item('Stake', money(row.stake)),
      item('Liability', money(row.liability)),
      item('P/L', <PLCell value={row.pl ?? null} currency={row.currency} formatAmount={formatAmount} />),
      item('Result', <SportsResultCell row={row} />),
    ]
  }
  if (row.__typename === 'CasinoBet') {
    return [
      item('Game', text(row.gameName)),
      item('Vendor', text(row.vendorName)),
      item('Table', text(row.tableId)),
      item('Stake', money(row.stake)),
      item('Payout', money(row.payout)),
      item('Win amount', money(row.winAmount)),
      item('P/L', <PLCell value={row.netAmount ?? null} currency={row.currency} formatAmount={formatAmount} />),
      item('Result', <OutcomeText status={row.status} includeVoid={false} />),
    ]
  }
  return [
    item('Matka', text(row.marketName)),
    item('Type', row.matkaType ? sentenceCase(row.matkaType) : <Dash />),
    item('Session', row.marketSession ? sentenceCase(row.marketSession) : <Dash />),
    item('Bid type', row.bidType ? sentenceCase(row.bidType) : <Dash />),
    item('Numbers', text(row.betNumbers)),
    item('Stake', money(row.betAmount)),
    item('Multiplier', matkaMultiplierLabel(row) ?? <Dash />),
    item('Potential win', money(row.potentialWin)),
    item('P/L', <PLCell value={matkaPL(row)} currency={row.currency} formatAmount={formatAmount} />),
    item('Result', <MatkaResultCell row={row} />),
  ]
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <DescriptionList.Section title={title}>{children}</DescriptionList.Section>
}

function roundDetailFailed(message: string) {
  toast({ title: 'Round detail', message, tone: 'error', duration: NOTIFICATION_DURATION_MS })
}

/** GM-Ag's round page, opened in a new tab; a refusal, a missing URL or a failure is a Round Detail toast. */
function RoundDetailButton({ row }: { row: CasinoBetItem }) {
  const [loading, setLoading] = useState(false)
  const [gmagRoundDetail] = useMutation(GMAG_ROUND_DETAIL)

  const openRound = useCallback(async () => {
    setLoading(true)
    try {
      const res = await gmagRoundDetail({ variables: roundDetailVariables(row) })
      if (res.errors?.length) {
        roundDetailFailed(roundDetailErrorMessage(res.errors))
        return
      }
      const url = res.data?.gmagRoundDetail?.url
      if (url) window.open(url, '_blank', 'noopener,noreferrer')
      else roundDetailFailed('No URL returned.')
    } catch (err: unknown) {
      roundDetailFailed(err instanceof Error ? err.message : 'Failed to load round detail')
    } finally {
      setLoading(false)
    }
  }, [gmagRoundDetail, row])

  return (
    <Button size="sm" loading={loading} onClick={() => void openRound()}>
      Round detail
    </Button>
  )
}

/** The whole bet: what the row shows and what it no longer has room for (device or round, campaign). */
export function BetDetailsDrawer({
  row,
  onClose,
  restoreFocusTo,
}: {
  row: BetItem | null
  onClose: () => void
  restoreFocusTo?: RefObject<HTMLElement | null>
}) {
  const { formatAmount } = useCurrency()
  const { formatDate } = useFormatDate()
  const deviceLines = row?.__typename === 'SportsBet' ? sportsDetailLines(row) : []
  const roundLines = row?.__typename === 'CasinoBet' ? casinoDetailLines(row) : []
  // The wallet and campaign go with the bonus and referral modules (owner 2026-12-10).
  const shown = betModuleColumns(useModulesOff())
  const campaignLines = row?.campaign && shown.campaign
    ? campaignDetailLines(row.campaign, (value) => formatDate(value, 'dd MMM yyyy'))
    : []

  return (
    <Drawer
      title="Bet details"
      sub={row ? `${betDomainLabel(row.__typename)} · ${formatDate(row.createdAt, 'dd MMM yyyy, HH:mm:ss')}` : undefined}
      size="md"
      open={row !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      restoreFocusTo={restoreFocusTo}
    >
      {row ? (
        <div className={styles.drawerBody}>
          <Section title="Bet">
            <DescriptionList
              items={[
                item('Player', <PlayerCell row={row} />),
                item('Domain', betDomainLabel(row.__typename)),
                ...domainItems(row, formatAmount),
                item('Status', <StatusBadge status={row.status} />),
                ...(shown.wallet ? [item('Wallet', <WalletBadge walletType={row.walletType} />)] : []),
                item('Bet ID', <span className={styles.mono}>{row.id}</span>),
              ]}
            />
          </Section>
          {deviceLines.length ? (
            <Section title="Device">
              <DescriptionList items={lineItems(deviceLines)} />
            </Section>
          ) : null}
          {row.__typename === 'CasinoBet' && (roundLines.length || canOpenRoundDetail(row) || isQtechBet(row)) ? (
            <Section title="Round">
              {roundLines.length ? <DescriptionList items={lineItems(roundLines)} /> : null}
              {canOpenRoundDetail(row) ? <RoundDetailButton row={row} /> : null}
              {/* QT's own record of the round; the link draws itself only on a QTech bet the caller may read. */}
              <QtechDetailLink playerId={row.userId} bet={row} />
            </Section>
          ) : null}
          {campaignLines.length ? (
            <Section title="Campaign">
              <DescriptionList items={lineItems(campaignLines)} />
            </Section>
          ) : null}
        </div>
      ) : null}
    </Drawer>
  )
}
