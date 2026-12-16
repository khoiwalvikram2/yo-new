import clsx from 'clsx'
import { IconChartBar } from '@tabler/icons-react'
import { formatMoney } from '@/ui/components/Money'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { useOverview } from '../overviewContext'
import { useOpenDetail } from '../detail/DetailContext'
import { BlockCard, EmptyBlock, Failed, glyph } from './parts'
import s from './table.module.css'
import b from './blocks.module.css'

/** "All whitelabels": one row per whitelabel, sorted by NGR, money in the platform's base currency; a row opens the
 *  whitelabel, whose drawer switches into it. */
export function WhitelabelsCard() {
  const { data, words, preset, count } = useOverview()
  const { getCurrencySymbol } = useCurrency()
  const openDetail = useOpenDetail()
  const w = data.whitelabels.data
  if (!w) return <BlockCard title="Whitelabels" busy={data.whitelabels.loading}>{data.whitelabels.loading ? null : <Failed />}</BlockCard>
  const symbol = getCurrencySymbol?.(w.currency) || w.currency
  // The base currency's own amounts: these are already converted by the server, so no second conversion here.
  const base = (v: number) => {
    const m = formatMoney(v)
    return `${m.negative ? '−' : ''}${symbol}${m.digits}`
  }
  if (w.rows.length === 0 || w.rows.every((r) => r.turnover === 0 && r.ngr === 0)) {
    return (
      <BlockCard title="Whitelabels" meta={words.head}>
        <EmptyBlock icon={glyph(IconChartBar)} title={preset === 'today' ? 'No activity in any whitelabel yet today' : 'No activity in any whitelabel in this period'} />
      </BlockCard>
    )
  }
  const rows = [...w.rows].sort((a, b) => b.ngr - a.ngr)
  const max = Math.max(1e-9, ...rows.map((r) => Math.abs(r.ngr)))
  return (
    <BlockCard title="Whitelabels" meta={words.head}>
      <table className={s.tbl}>
        <thead>
          <tr>
            <th scope="col">Whitelabel</th>
            <th scope="col">NGR</th>
            <th scope="col" className={s.hidePhone}>GGR</th>
            <th scope="col" className={s.hidePhone}>Turnover</th>
            <th scope="col">Active</th>
            <th scope="col" className={s.hidePhone}>Withdrawals waiting</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <button type="button" className={s.wlName} onClick={() => openDetail(`wl:${r.id}`)}>{r.name}</button>
                <div className={s.s}>{r.currency === w.currency ? r.currency : `${r.currency} → ${w.currency}`}{r.turnover === 0 ? ' · no bets in this period' : ''}</div>
              </td>
              <td>
                <div className={r.ngr < 0 ? s.neg : undefined}>{base(r.ngr)}</div>
                <div className={clsx(s.cellbar, r.ngr < 0 && s.neg)} aria-hidden="true"><i style={{ width: `${(Math.abs(r.ngr) / max) * 100}%` }} /></div>
              </td>
              <td className={s.hidePhone}>{base(r.ggr)}</td>
              <td className={s.hidePhone}>{base(r.turnover)}</td>
              <td>{count(r.activePlayers)}</td>
              <td className={s.hidePhone}>{r.pendingWithdrawals ? `${count(r.pendingWithdrawals)} · ${base(r.pendingWithdrawalAmount)}` : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className={b.note}>{`Money in ${w.currency} at today's rates. Open a whitelabel to switch into it.`}</p>
    </BlockCard>
  )
}
