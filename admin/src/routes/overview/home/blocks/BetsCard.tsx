import { useState } from 'react'
import { IconTicket } from '@tabler/icons-react'
import { SegmentedControl } from '@/ui/components/SegmentedControl'
import { StatusPill } from '@/ui/components/StatusPill'
import { ROUTES } from '@/shared/core/constants'
import { useModulesOff } from '@/shared/core/moduleAccessStore'
import type { AdminModule } from '@/shared/core/adminModules'
import { useOverview } from '../overviewContext'
import { useOpenDetail } from '../detail/DetailContext'
import { BlockCard, CardLink, EmptyBlock, Failed, glyph, productName } from './parts'
import s from './blocks.module.css'

const LISTS = [
  { value: 'big', label: 'Biggest bets' },
  { value: 'win', label: 'Top winners' },
] as const
const OUTCOME: Record<string, string> = { open: 'Open', won: 'Won', lost: 'Lost' }

/** Bets: the period's biggest bets or its top winners, five rows of one primary and one secondary line; a row opens the
 *  player. */
export function BetsCard() {
  const { data, preset, money, count } = useOverview()
  const openDetail = useOpenDetail()
  const [list, setList] = useState<'big' | 'win'>('big')
  const off = useModulesOff()
  const insights = data.insights.data
  const link = <CardLink to={ROUTES.BETS}>Bet list</CardLink>
  if (!insights) return <BlockCard title="Bets" busy={data.insights.loading} link={link}>{data.insights.loading ? null : <Failed />}</BlockCard>
  // A product the whitelabel switched off leaves no bet behind (owner, 2026-12-10).
  const bigBets = insights.bigBets.filter((b) => !off.includes(b.product as AdminModule))
  if (bigBets.length === 0 && insights.topWinners.length === 0) {
    return (
      <BlockCard title="Bets" link={link}>
        <EmptyBlock icon={glyph(IconTicket)} title={preset === 'today' ? 'No bets yet today' : 'No bets in this period'} />
      </BlockCard>
    )
  }
  const control = <SegmentedControl<'big' | 'win'> label="List" size="sm" value={list} options={LISTS} onChange={setList} />
  return (
    <BlockCard title="Bets" right={control} link={link}>
      <ul className={s.rows}>
        {list === 'big'
          ? bigBets.slice(0, 5).map((b) => (
            <li key={b.id}>
              <button type="button" className={s.row} onClick={() => openDetail(`player:${b.userId}`)}>
                <span className={s.p}>{b.username}</span>
                <span className={s.n}>{money(b.amount)}</span>
                <span className={s.s}>{`${productName(b.product)} · ${b.label}`}</span>
                <span className={s.ns}><StatusPill status={b.outcome}>{OUTCOME[b.outcome] ?? productName(b.outcome)}</StatusPill></span>
              </button>
            </li>
          ))
          : insights.topWinners.slice(0, 5).map((w) => (
            <li key={w.userId}>
              <button type="button" className={s.row} onClick={() => openDetail(`player:${w.userId}`)}>
                <span className={s.p}>{w.username}</span>
                <span className={`${s.n} ${s.pos}`}>{`+${money(w.profit)}`}</span>
                <span className={s.s}>{`${count(w.bets)} ${w.bets === 1 ? 'bet' : 'bets'}`}</span>
                <span className={s.ns} />
              </button>
            </li>
          ))}
      </ul>
    </BlockCard>
  )
}
