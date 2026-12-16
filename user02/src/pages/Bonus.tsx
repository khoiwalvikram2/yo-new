import { useState, useEffect, useMemo, useRef } from 'react'
import { Gift, RefreshCw, Clock, CheckCircle, XCircle, AlertCircle, Calendar, Search, X } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import ModalSurface from '@/components/modals/ModalSurface'
import { formatAmount } from '@/lib/currency'
import { graphqlRequest } from '@/lib/graphqlClient'
import { notify } from '@/lib/notify'
import { extractApiMessage } from '@/lib/errors'
import type { CurrencyCode } from '@/types'
import { useNavigate } from 'react-router-dom'
import StakePageHeader from '@/components/StakePageHeader'
import { SwitchBonusModal } from '@/components/bonus/SwitchBonusModal'
import { ActivateDepositBonusModal } from '@/components/bonus/ActivateDepositBonusModal'
import type { BonusTermsInfo } from '@/components/bonus/BonusTerms'
import { formatBonusDate, formatWageringRequirement, wageringWalletLabel } from '@/components/bonus/bonusFormat'
import { depositChoiceNote, missingQueryFields } from '@/components/bonus/depositGroups'
import {
  bonusStatusLabels,
  buildBonusHistoryRows,
  canActivateCard,
  cardForfeitedAt,
  cardStatus,
  isMainWalletCard,
  openSiblingCount,
  wageringWalletOf,
  type BonusHistoryRow,
  type BonusStatus,
  type WageringWallet,
} from '@/components/bonus/bonusHistoryRows'
import { usePageSEO } from '@/hooks/usePageSEO'
import { switchBonus } from '@/lib/api/user'
import CustomDatePicker from '@/components/statements/CustomDatePicker'
import {
  getStartOfDayKolkata,
  getEndOfDayKolkata,
  getTodayKolkata,
  getYesterdayKolkata,
  addDaysKolkata,
} from '@/lib/dateUtils'
import '@/styles/account/bonus.css'

/** A bonus card from bonusData; `status` is the server's (pending, active, completed, expired, cancelled). */
type BonusItem = {
  id: string
  name: string
  amount: number
  currency?: string
  status: string
  createdAt: string | null
  awardedAt: string | null
  /** When the player activated or claimed it; null from a user-backend that does not know the field yet. */
  activatedAt: string | null
  /** When the card ended; for a forfeited (cancelled) card, when it was forfeited. */
  completedAt: string | null
  expiresAt: string | null
  depositAmount: number | null
  /** The deposit that created this card ('dr:123', 'wlp:45' ...); cards with one ref are one deposit's choices. */
  depositRef: string | null
  wageringAmount: number
  fulfilledAmount: number
  firstDepositRequired: boolean
  firstDepositMade: boolean
  distributionType?: string
  type?: string
  /** The campaign's wagering multiple. */
  wagering: number | null
  releaseType: string | null
  /** A Roll Over card's wagering wallet; 'bonus' when the server sends null or does not know the field yet. */
  wageringWallet: WageringWallet
}

type HistoryRow = BonusHistoryRow<BonusItem>
type StatusFilter = 'all' | BonusStatus

/**
 * Fields a user-backend from before them rejects (the whole query fails): the page asks for them until the server
 * names one as unknown, then asks without it for the rest of the visit (loadBonuses).
 */
const OPTIONAL_FIELDS = ['depositRef', 'activatedAt', 'wageringWallet'] as const
type OptionalField = (typeof OPTIONAL_FIELDS)[number]

const bonusDataQuery = (fields: ReadonlySet<OptionalField>) => `
        query {
          bonusData {
            meta { code message }
            data {
              id
              bonusAmount
              createdAt
              awardedAt
              completedAt
              ${fields.has('activatedAt') ? 'activatedAt' : ''}
              depositAmount
              ${fields.has('depositRef') ? 'depositRef' : ''}
              expiresAt
              wageringAmount
              ${fields.has('wageringWallet') ? 'wageringWallet' : ''}
              fulfilledAmount
              status
              firstDepositRequired
              firstDepositMade
              currency
              distributionType
              type
              campaignDetails {
                name
                type
                currency
                distributionType
                wagering
                releaseType
              }
            }
          }
        }
      `

// `bonusId` goes in as a variable, not spliced into the document text.
const ACTIVATE_BONUS = `
        mutation ActivateBonus($bonusId: ID!) {
          activateBonus(bonusId: $bonusId) {
            meta { code message }
            data { id status }
          }
        }
      `

const text = (value: unknown) => (typeof value === 'string' && value ? value : null)
const amountOf = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : Number(value) || 0)

function toBonusItem(b: any): BonusItem {
  const cd = b.campaignDetails
  return {
    id: String(b.id),
    name: cd?.name || 'Bonus',
    amount: amountOf(b.bonusAmount),
    currency: text(b.currency) ?? text(cd?.currency) ?? undefined,
    status: text(b.status) ?? '',
    createdAt: text(b.createdAt),
    awardedAt: text(b.awardedAt),
    activatedAt: text(b.activatedAt),
    completedAt: text(b.completedAt),
    expiresAt: text(b.expiresAt),
    depositAmount: typeof b.depositAmount === 'number' ? b.depositAmount : null,
    depositRef: text(b.depositRef),
    wageringAmount: amountOf(b.wageringAmount),
    fulfilledAmount: amountOf(b.fulfilledAmount),
    firstDepositRequired: Boolean(b.firstDepositRequired),
    firstDepositMade: Boolean(b.firstDepositMade),
    distributionType: text(b.distributionType) ?? text(cd?.distributionType) ?? undefined,
    type: text(b.type) ?? text(cd?.type) ?? undefined,
    wagering: typeof cd?.wagering === 'number' ? cd.wagering : null,
    releaseType: text(cd?.releaseType),
    wageringWallet: wageringWalletOf(b.wageringWallet),
  }
}

const termsOf = (bonus: BonusItem): BonusTermsInfo & { id: string; distributionType?: string } => ({
  id: bonus.id,
  name: bonus.name,
  amount: bonus.amount,
  currency: bonus.currency,
  wagering: bonus.wagering,
  wageringAmount: bonus.wageringAmount,
  releaseType: bonus.releaseType,
  expiresAt: bonus.expiresAt,
  distributionType: bonus.distributionType,
  wageringWallet: bonus.wageringWallet,
})

const money = (value: number, currency?: string) => formatAmount(value, currency as CurrencyCode)
const claimVerb = (bonus: BonusItem) => (bonus.distributionType === 'instant_cash' ? 'Claim' : 'Activate')

// Status chips (nova-account.css tones).
const statusChips: Record<BonusStatus, { tone: string; Icon: typeof Clock }> = {
  available: { tone: 'is-pending', Icon: AlertCircle },
  active: { tone: 'is-info', Icon: Clock },
  awarded: { tone: 'is-success', Icon: CheckCircle },
  expired: { tone: 'is-neutral', Icon: XCircle },
  forfeited: { tone: 'is-failed', Icon: XCircle },
}

function StatusChip({ status }: { status: BonusStatus }) {
  const { tone, Icon } = statusChips[status]
  return <span className={`nova-acct-chip ${tone}`}><Icon aria-hidden="true" />{bonusStatusLabels[status]}</span>
}

/** The View modal's subtitle: the deposit (or the bonus type), its date and its ID. */
function describeRow(row: HistoryRow) {
  const head = row.depositRef
    ? ['Deposit', row.depositAmount != null ? money(row.depositAmount, row.currency) : ''].join(' ').trim()
    : row.typeLabel
  return [head, row.date ? formatBonusDate(row.date, true) : null, `ID ${row.id}`].filter(Boolean).join(' · ')
}

/** The date filter's range in ms (India days, as Account Statement); null for every date, and for a custom range until
 * both ends are picked. */
function dateRangeFor(filter: string, customStart: string, customEnd: string): { start: number; end: number } | null {
  const days = (from: string, to: string) => ({ start: getStartOfDayKolkata(from).getTime(), end: getEndOfDayKolkata(to).getTime() })
  const today = getTodayKolkata()
  if (filter === 'today') return days(today, today)
  if (filter === 'yesterday') return days(getYesterdayKolkata(), getYesterdayKolkata())
  if (filter === '7days') return days(addDaysKolkata(today, -7), today)
  if (filter === 'month') return days(`${today.slice(0, 8)}01`, today)
  if (filter === 'custom' && customStart && customEnd) return days(customStart, customEnd)
  return null
}

export default function BonusPage() {
  usePageSEO({
    title: 'Bonuses',
    description: 'View and claim your bonuses and rewards'
  })

  const { isAuthenticated, openAuthModal, user, syncWallet } = useAuth()
  const navigate = useNavigate()

  // Check if user is a credit player (should not access bonus page)
  const playerType = (user as any)?.playerType || 'REGULAR'
  const isCreditPlayer = playerType === 'AGENT_CREDIT' || playerType === 'WHITELABEL_CREDIT'

  // Redirect credit players - they cannot access bonus page
  useEffect(() => {
    if (isAuthenticated && isCreditPlayer) {
      navigate('/', { replace: true })
    }
  }, [isAuthenticated, isCreditPlayer, navigate])

  const [bonuses, setBonuses] = useState<BonusItem[]>([])
  const [loading, setLoading] = useState(true)
  const supportedFields = useRef(new Set<OptionalField>(OPTIONAL_FIELDS))

  // The row whose cards are open (View), and the card the player is about to take.
  const [viewKey, setViewKey] = useState<string | null>(null)
  const [confirmBonus, setConfirmBonus] = useState<BonusItem | null>(null)
  const [switchToBonus, setSwitchToBonus] = useState<BonusItem | null>(null)
  const [showFirstDepositModal, setShowFirstDepositModal] = useState(false)
  const [busy, setBusy] = useState(false)

  // Filters (the same strip as Account Statement); every date by default, so an older open bonus is not hidden.
  const [dateFilter, setDateFilter] = useState<string>('all')
  const [customStartDate, setCustomStartDate] = useState<string>('')
  const [customEndDate, setCustomEndDate] = useState<string>('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [searchQuery, setSearchQuery] = useState('')

  const { rows, now } = useMemo(() => {
    const now = Date.now()
    return { rows: buildBonusHistoryRows(bonuses, now), now }
  }, [bonuses])
  const activeBonus = useMemo(() => bonuses.find((bonus) => bonus.status === 'active') ?? null, [bonuses])
  const viewRow = viewKey ? rows.find((row) => row.key === viewKey) ?? null : null
  const rowOf = (bonus: BonusItem) => rows.find((row) => row.cards.includes(bonus)) ?? null
  const siblingsOf = (bonus: BonusItem) => {
    const row = rowOf(bonus)
    return row ? openSiblingCount(row, bonus, now) : 0
  }

  // A row that is gone after a reload closes its modal.
  useEffect(() => {
    if (viewKey && !viewRow) setViewKey(null)
  }, [viewKey, viewRow])

  const filteredRows = useMemo(() => {
    const range = dateRangeFor(dateFilter, customStartDate, customEndDate)
    const query = searchQuery.trim().toLowerCase()
    return rows.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false
      if (range) {
        const time = row.date ? Date.parse(row.date) : NaN
        if (!(time >= range.start && time <= range.end)) return false
      }
      if (!query) return true
      const haystack = [row.typeLabel, bonusStatusLabels[row.status], row.id, row.depositAmount, row.bonusAmount, ...row.cards.map((card) => card.name)]
      return haystack.some((value) => value != null && String(value).toLowerCase().includes(query))
    })
  }, [rows, statusFilter, searchQuery, dateFilter, customStartDate, customEndDate])
  const filtersChanged = searchQuery !== '' || dateFilter !== 'all' || statusFilter !== 'all'

  /**
   * Reads the cards. A user-backend that does not know an optional field rejects the whole query; it is asked again
   * without each field it names, which is then left out for the rest of the visit.
   */
  const fetchBonusData = async () => {
    type BonusDataResponse = { bonusData: { meta: any; data: any[] } }
    for (;;) {
      try {
        return await graphqlRequest<BonusDataResponse>(bonusDataQuery(supportedFields.current))
      } catch (error) {
        const missing = missingQueryFields(error, [...supportedFields.current])
        if (missing.length === 0) throw error
        for (const field of missing) supportedFields.current.delete(field as OptionalField)
      }
    }
  }

  // Reads the list again (quietly: no error notice of its own)
  const loadBonuses = async (showLoadingState = true, quiet = false) => {
    if (showLoadingState) setLoading(true)
    try {
      const response = await fetchBonusData()
      if (response.bonusData?.data) setBonuses(response.bonusData.data.map(toBonusItem))
    } catch (error: any) {
      console.error('Failed to load bonuses:', error)
      if (!quiet) notify.error(extractApiMessage(error))
    } finally {
      if (showLoadingState) setLoading(false)
    }
  }

  useEffect(() => {
    if (!isAuthenticated) return
    loadBonuses()
  }, [isAuthenticated])

  // Activate (or Claim) on a card in the View modal.
  const startActivation = (bonus: BonusItem) => {
    // A signup card that needs a first deposit: the player is sent to deposit first.
    if (bonus.firstDepositRequired && !bonus.firstDepositMade) {
      setShowFirstDepositModal(true)
      return
    }
    // Only one bonus can be active: the player is first asked to forfeit it (switchBonus forfeits it, then activates this one).
    if (activeBonus) {
      setSwitchToBonus(bonus)
      return
    }
    setConfirmBonus(bonus)
  }

  /** After a confirmed activation or switch: on success the modals close; in every case the list is read again. */
  const finishClaim = async (ok: boolean, success: string) => {
    if (ok) {
      setViewKey(null)
      notify.success(success)
      try {
        await syncWallet?.()
      } catch {
        // The wallet catches up on its next refresh.
      }
    }
    // A refusal ('A bonus of this deposit was already taken', 'Bonus not found or not in pending status') means the
    // list is out of date: the server's message is shown and the list read again.
    await loadBonuses(false, !ok)
  }

  const confirmActivation = async () => {
    const bonus = confirmBonus
    if (!bonus) return
    const claim = claimVerb(bonus) === 'Claim'
    let ok = false
    setBusy(true)
    try {
      const result = await graphqlRequest<{ activateBonus: { meta?: { code?: number; message?: string } } }>(ACTIVATE_BONUS, { bonusId: bonus.id })
      ok = result.activateBonus?.meta?.code === 200
      if (!ok) notify.error(result.activateBonus?.meta?.message || `Failed to ${claim ? 'claim' : 'activate'} bonus`)
    } catch (error) {
      notify.error(extractApiMessage(error))
    } finally {
      setBusy(false)
      setConfirmBonus(null)
    }
    await finishClaim(ok, claim ? 'Bonus claimed successfully' : 'Bonus activated successfully')
  }

  const confirmSwitch = async () => {
    const bonus = switchToBonus
    if (!bonus) return
    let ok = false
    setBusy(true)
    try {
      const result = await switchBonus(bonus.id)
      ok = result.meta?.code === 200
      if (!ok) notify.error(result.meta?.message || 'Failed to switch bonus')
    } catch (error) {
      notify.error(extractApiMessage(error))
    } finally {
      setBusy(false)
      setSwitchToBonus(null)
    }
    await finishClaim(ok, 'Bonus switched successfully')
  }

  if (!isAuthenticated) {
    // Runs after every hook: an early return above the hooks would change hook
  // order between renders (playerType arrives asynchronously) and crash the
  // page. The redirect is handled by the effect above.
  if (isCreditPlayer) {
    return null
  }

  return (
      <div className="bon-page">
        <StakePageHeader title="Bonus History" />
        <div className="nova-acct-panel bon-empty is-login">
          <div className="bon-empty-icon is-gift">
            <Gift aria-hidden="true" />
          </div>
          <h2 className="bon-empty-title">
            Access Your Bonuses
          </h2>
          <p className="bon-empty-text">
            Please log in to view and claim your bonuses
          </p>
          <button
            type="button"
            onClick={() => openAuthModal()}
            className="bon-btn bon-btn-primary bon-empty-action"
          >
            Log In
          </button>
        </div>
      </div>
    )
  }

  const viewAvailable = viewRow ? viewRow.cards.filter((card) => canActivateCard(viewRow, card, now)).length : 0

  return (
    <div className="bon-page">
      <StakePageHeader title="Bonus History" />

      <div className="bon-section">
        {/* Filters - one hairline strip, same as Account Statement */}
        <div className="bon-filters">
          <div className="bon-filter-row">
            <div className="bon-search">
              <Search className="bon-filter-icon" aria-hidden="true" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by type, amount, status, ID..."
                aria-label="Search bonuses"
                className="bon-input"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="bon-search-clear"
                  aria-label="Clear search"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="bon-date-group">
              <div className="bon-date-select">
                <Calendar className="bon-filter-icon" aria-hidden="true" />
                <select
                  value={dateFilter}
                  aria-label="Date range"
                  onChange={(e) => {
                    setDateFilter(e.target.value)
                    if (e.target.value !== 'custom') {
                      setCustomStartDate('')
                      setCustomEndDate('')
                    }
                  }}
                  className="bon-select has-icon"
                >
                  <option value="all">All Dates</option>
                  <option value="today">Today</option>
                  <option value="yesterday">Yesterday</option>
                  <option value="7days">Last 7 Days</option>
                  <option value="month">Current Month</option>
                  <option value="custom">Custom Range</option>
                </select>
              </div>
              {dateFilter === 'custom' && (
                <div className="bon-range">
                  <CustomDatePicker
                    value={customStartDate}
                    onChange={setCustomStartDate}
                    max={customEndDate || new Date().toISOString().split('T')[0]}
                    placeholder="Start date"
                  />
                  <span className="bon-range-arrow" aria-hidden="true">
                    →
                  </span>
                  <CustomDatePicker
                    value={customEndDate}
                    onChange={setCustomEndDate}
                    min={customStartDate}
                    max={new Date().toISOString().split('T')[0]}
                    placeholder="End date"
                  />
                  {(customStartDate || customEndDate) && (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomStartDate('')
                        setCustomEndDate('')
                      }}
                      className="bon-range-clear"
                      aria-label="Clear dates"
                      title="Clear dates"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>
            <select
              value={statusFilter}
              aria-label="Status"
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              className="bon-select bon-status-select"
            >
              <option value="all">All Status</option>
              {(Object.keys(bonusStatusLabels) as BonusStatus[]).map((status) => (
                <option key={status} value={status}>{bonusStatusLabels[status]}</option>
              ))}
            </select>
            {filtersChanged && (
              <div className="bon-count">
                {filteredRows.length} result{filteredRows.length !== 1 ? 's' : ''}
              </div>
            )}
          </div>
        </div>

        {loading ? (
          <div className="nova-acct-panel bon-loading">
            <RefreshCw className="bon-loading-icon animate-spin" aria-hidden="true" />
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="nova-acct-panel bon-empty">
            <div className="bon-empty-icon">
              <Clock aria-hidden="true" />
            </div>
            <p className="bon-empty-title">
              {rows.length === 0 ? 'No bonus history' : 'No results found'}
            </p>
            <p className="bon-empty-text">
              {rows.length === 0 ? 'Your bonuses will appear here' : 'Try changing filters or search'}
            </p>
          </div>
        ) : (
          /* One row per deposit (its bonuses open with View) and one per bonus no deposit gave; stacked blocks on phones */
          <div className="nova-acct-panel bon-history">
            <div className="bon-table-wrap">
              <table className="bon-table bon-stack" aria-label="Bonus History">
                <thead>
                  <tr>
                    <th scope="col">Date</th>
                    <th scope="col">Bonus Type</th>
                    <th scope="col" className="is-num">Deposit Amount</th>
                    <th scope="col" className="is-num">Bonus Amount</th>
                    <th scope="col">Status</th>
                    <th scope="col">ID</th>
                    <th scope="col" className="is-action">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((row) => (
                    <tr key={row.key}>
                      <td data-label="Date" className="bon-cell-date">{row.date ? formatBonusDate(row.date, true) : '-'}</td>
                      <td data-label="Bonus Type" className="bon-cell-type">{row.typeLabel}</td>
                      <td data-label="Deposit Amount" className="is-num">{row.depositAmount != null ? money(row.depositAmount, row.currency) : null}</td>
                      <td data-label="Bonus Amount" className="is-num bon-cell-bonus">{row.bonusAmount != null ? money(row.bonusAmount, row.currency) : null}</td>
                      <td data-label="Status"><StatusChip status={row.status} /></td>
                      <td data-label="ID" className="bon-cell-id">{row.id}</td>
                      <td className="is-action">
                        <button
                          type="button"
                          onClick={() => setViewKey(row.key)}
                          aria-label={`View ${row.typeLabel} bonus ${row.id}`}
                          className="bon-view-btn"
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* View: the row's cards; an open card of a deposit with nothing taken has Activate (Claim for instant cash) */}
      {viewRow && (
        <ModalSurface
          open
          onClose={() => setViewKey(null)}
          title="Bonus Details"
          description={describeRow(viewRow)}
          size="lg"
          className="bon-modal bon-view-modal"
        >
          <div className="nova-modal-body bon-view">
            {viewRow.depositRef && viewAvailable > 1 && (
              <p className="bon-view-note">{depositChoiceNote(viewAvailable)}</p>
            )}
            <div className="bon-view-wrap">
              <table className="bon-cards bon-stack" aria-label="Bonuses">
                <thead>
                  <tr>
                    <th scope="col">Bonus Name</th>
                    <th scope="col" className="is-num">Bonus Amount</th>
                    <th scope="col">Status</th>
                    <th scope="col">Wagering</th>
                    <th scope="col">Dates</th>
                    <th scope="col" className="is-action">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {viewRow.cards.map((card) => {
                    const status = cardStatus(viewRow, card, now)
                    const progress = status === 'active' && card.wageringAmount > 0
                      ? Math.min((card.fulfilledAmount / card.wageringAmount) * 100, 100)
                      : null
                    const awarded = card.awardedAt ?? card.createdAt
                    const forfeitedAt = cardForfeitedAt(viewRow, card, now)
                    const verb = claimVerb(card)
                    return (
                      <tr key={card.id}>
                        <td data-label="Bonus Name" className="bon-cell-name">{card.name}</td>
                        <td data-label="Bonus Amount" className="is-num">{money(card.amount, card.currency)}</td>
                        <td data-label="Status"><StatusChip status={status} /></td>
                        <td data-label="Wagering">
                          <span className="bon-wager-cell">
                            <span>{formatWageringRequirement(card.wagering, card.wageringAmount, card.currency)}</span>
                            {/* Only a main-wallet card is marked: a bonus-wallet card (the usual one) stays as it was */}
                            {isMainWalletCard(card) && <span className="bon-wager-wallet">{wageringWalletLabel('main')}</span>}
                            {progress != null && (
                              <span className="bon-progress">
                                {/* eslint-disable-next-line no-restricted-syntax -- the wagering progress is a dynamic width */}
                                <span className="bon-bar" aria-hidden="true"><span style={{ width: `${progress}%` }} /></span>
                                <span className="bon-progress-figs">
                                  {money(card.fulfilledAmount, card.currency)} / {money(card.wageringAmount, card.currency)}
                                </span>
                              </span>
                            )}
                          </span>
                        </td>
                        <td data-label="Dates">
                          <span className="bon-dates">
                            <span><span>Awarded: </span>{awarded ? formatBonusDate(awarded, true) : '-'}</span>
                            {card.expiresAt && <span><span>Expires: </span>{formatBonusDate(card.expiresAt, true)}</span>}
                            {forfeitedAt && <span><span>Forfeited: </span>{formatBonusDate(forfeitedAt, true)}</span>}
                          </span>
                        </td>
                        <td className="is-action">
                          {status === 'available' ? (
                            <button
                              type="button"
                              onClick={() => startActivation(card)}
                              disabled={busy}
                              aria-label={`${verb} ${card.name}`}
                              className="bon-take-btn"
                            >
                              {verb}
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </ModalSurface>
      )}

      {/* With an active bonus: forfeit it first (switchBonus), the deposit's other cards with it */}
      <SwitchBonusModal
        isOpen={switchToBonus != null}
        onClose={() => setSwitchToBonus(null)}
        onConfirm={confirmSwitch}
        currentBonus={activeBonus ? {
          id: activeBonus.id,
          name: activeBonus.name,
          amount: activeBonus.amount,
          currency: activeBonus.currency,
          wagered: activeBonus.fulfilledAmount,
          rollingX: activeBonus.wageringAmount,
          mainWallet: isMainWalletCard(activeBonus),
        } : null}
        newBonus={switchToBonus ? termsOf(switchToBonus) : null}
        isLoading={busy}
        otherBonusCount={switchToBonus ? siblingsOf(switchToBonus) : 0}
      />

      {/* No active bonus: confirm the card's terms; the deposit's other cards will be forfeited */}
      <ActivateDepositBonusModal
        isOpen={confirmBonus != null}
        onClose={() => setConfirmBonus(null)}
        onConfirm={confirmActivation}
        bonus={confirmBonus ? termsOf(confirmBonus) : null}
        otherBonusCount={confirmBonus ? siblingsOf(confirmBonus) : 0}
        isLoading={busy}
      />

      {/* First Deposit Required Modal */}
      {showFirstDepositModal && (
        <ModalSurface open={showFirstDepositModal} onClose={() => setShowFirstDepositModal(false)} title="First Deposit Required" size="md" className="nova-first-deposit-modal bon-modal">
            <div className="nova-modal-body bon-firstdep">
              {/* Icon */}
              <div className="bon-firstdep-icon">
                <AlertCircle aria-hidden="true" />
              </div>

              {/* Message */}
              <p className="bon-firstdep-text">
                To activate the Sign Up Bonus, you need to make your first deposit. Complete your deposit and come back to claim your bonus!
              </p>

              {/* Buttons */}
              <div className="nova-modal-actions bon-firstdep-actions">
                <button
                  type="button"
                  onClick={() => {
                    setShowFirstDepositModal(false)
                    navigate('/deposit')
                  }}
                  className="nova-button w-full"
                >
                  Go to Deposit
                </button>
                <button
                  type="button"
                  onClick={() => setShowFirstDepositModal(false)}
                  className="nova-button nova-button-secondary w-full"
                >
                  Maybe Later
                </button>
              </div>
            </div>
        </ModalSurface>
      )}
    </div>
  )
}
