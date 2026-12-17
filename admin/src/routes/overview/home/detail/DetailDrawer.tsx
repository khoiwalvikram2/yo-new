import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@apollo/client'
import { IconChevronLeft } from '@tabler/icons-react'
import clsx from 'clsx'
import type { DateRangePreset } from '@/state/dashboardStore'
import { Drawer } from '@/ui/components/Drawer'
import { IconButton } from '@/ui/components/IconButton'
import { buttonClassName } from '@/ui/components/buttonClassName'
import { DuoIcon } from '@/ui/duotone/DuoIcon'
import { DASH_ICON } from '@/ui/duotone/meanings'
import { useSuperAdminMode } from '@/shell/topbar/useSuperAdminMode'
import { DASHBOARD_PLAYER_QUERY } from '../../graphql'
import type { OverviewData } from '../useOverviewData'
import type { OverviewGates } from '../overviewGates'
import { periodWords, type Bucket } from '../paceModel'
import { useIstNow } from '../useIstNow'
import type { DetailKey } from './detailKeys'
import { detailHead, detailIcon, splitKey, type DetailAction, type QueueId } from './detailHead'
import { useMoneyWords, type DetailCtx } from './detailModel'
import { QueueDetail } from './QueueDetail'
import { MetricDetail } from './MetricDetail'
import { CashDetail } from './CashDetail'
import { PlayersDetail } from './PlayersDetail'
import { RiskDetail, EventDetail } from './RiskDetail'
import { ProductDetail } from './ProductDetail'
import { PlayerDetail } from './PlayerDetail'
import { AgentDetail } from './AgentDetail'
import { WhitelabelDetail } from './WhitelabelDetail'
import styles from './detail.module.css'

export interface DetailDrawerProps {
  openKey: DetailKey | null
  onClose: () => void
  data: OverviewData
  gates: OverviewGates
  dateRange: { dateFrom: string; dateTo: string }
  bucket: Bucket
  preset: DateRangePreset
}

/** The footer's "Switch to …": the sidebar's whitelabel switcher, mounted only while a whitelabel drawer is open. */
function SwitchButton({ id, label, done }: { id: string; label: string; done: () => void }) {
  const mode = useSuperAdminMode()
  return (
    <button
      type="button"
      className={buttonClassName({ variant: 'primary', block: true })}
      onClick={() => {
        mode.setMode('whitelabel')
        mode.selectWhitelabel(id)
        done()
      }}
    >
      {label}
    </button>
  )
}

function Footer({ action, close }: { action: DetailAction; close: () => void }) {
  if ('switchTo' in action) return <SwitchButton id={action.switchTo.id} label={action.label} done={close} />
  return <Link className={buttonClassName({ variant: 'primary', block: true })} to={action.to} onClick={close}>{action.label}</Link>
}

function Content({ ctx, k }: { ctx: DetailCtx; k: DetailKey }): ReactNode {
  const [kind, id] = splitKey(k)
  switch (kind) {
    case 'queue': return <QueueDetail ctx={ctx} id={id as QueueId} />
    case 'metric': return <MetricDetail ctx={ctx} id={id as 'ngr'} />
    case 'cash': return <CashDetail ctx={ctx} id={id as 'dep'} />
    case 'players': return <PlayersDetail ctx={ctx} id={id as 'active'} />
    case 'risk': return <RiskDetail ctx={ctx} />
    case 'event': return <EventDetail ctx={ctx} id={id} />
    case 'product': return <ProductDetail ctx={ctx} id={id as 'sports'} />
    case 'player': return <PlayerDetail ctx={ctx} id={id} />
    case 'agent': return <AgentDetail ctx={ctx} id={id} />
    default: return <WhitelabelDetail ctx={ctx} id={id} />
  }
}

/**
 * The overview's details drawer (mockup drawer.js): the kit Drawer, a right panel on wide screens and a bottom sheet
 * on phones, with a kicker, a title, the content of what was clicked and one ink button. Rows inside open the next
 * drawer on a back stack; the back arrow pops it; closing clears it and tells the page.
 */
export function DetailDrawer({ openKey, onClose, data, gates, dateRange, bucket, preset }: DetailDrawerProps) {
  // The stack starts again whenever the page opens a new key (adjusting state while rendering, as React advises).
  const [state, setState] = useState<{ root: DetailKey | null; stack: DetailKey[] }>({ root: openKey, stack: [] })
  if (state.root !== openKey) setState({ root: openKey, stack: [] })
  const current = state.stack[state.stack.length - 1] ?? openKey
  const depth = state.stack.length

  const now = useIstNow()
  const { crossSite } = useMoneyWords()
  const running = preset === 'today' && now.valueOf() < Date.parse(dateRange.dateTo)
  const words = periodWords(preset, running, now.format('HH:mm'))
  const ctx: DetailCtx = {
    data,
    gates,
    dateRange,
    bucket,
    preset,
    words,
    money: gates.revenue,
    crossSite,
    open: (key) => setState((s) => ({ ...s, stack: [...s.stack, key] })),
  }

  const playerId = current?.startsWith('player:') ? current.slice('player:'.length) : null
  const playerQ = useQuery(DASHBOARD_PLAYER_QUERY, { variables: { id: playerId }, skip: !playerId, errorPolicy: 'all' })
  const head = current ? detailHead(current, data, words, playerQ.data?.playerProfile?.username ?? undefined, now.valueOf()) : null

  // A row that opened the next drawer is gone: focus goes to the back arrow, or to the content on the way back home.
  const backRef = useRef<HTMLButtonElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const lastDepth = useRef(depth)
  useEffect(() => {
    if (depth !== lastDepth.current) (backRef.current ?? bodyRef.current)?.focus({ preventScroll: true })
    lastDepth.current = depth
    bodyRef.current?.parentElement?.scrollTo?.({ top: 0 })
  }, [depth, current])

  const close = () => {
    setState({ root: openKey, stack: [] })
    onClose()
  }

  return (
    <Drawer
      open={!!current}
      onOpenChange={(open) => { if (!open) close() }}
      size="sm"
      title={head?.title ?? ''}
      sub={head ? <>{head.live ? <span className={styles.live} aria-hidden="true" /> : null}{head.kicker}</> : undefined}
      className={clsx(styles.panel, depth > 0 && styles.withBack)}
      footer={head?.action ? <Footer action={head.action} close={close} /> : undefined}
    >
      {depth > 0 ? (
        <IconButton
          ref={backRef}
          className={styles.back}
          label="Back"
          icon={<IconChevronLeft size={20} stroke={1.75} />}
          onClick={() => setState((s) => ({ ...s, stack: s.stack.slice(0, -1) }))}
        />
      ) : null}
      {current ? <span className={styles.dico}><DuoIcon name={DASH_ICON[detailIcon(current)]} size={22} /></span> : null}
      <div ref={bodyRef} tabIndex={-1} className={styles.body}>
        {current ? <Content key={current} ctx={ctx} k={current} /> : null}
      </div>
    </Drawer>
  )
}
