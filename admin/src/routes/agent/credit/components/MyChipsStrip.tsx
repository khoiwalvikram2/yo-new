import { CHIP_FIGURE_LABELS, CHIP_FIGURE_LOADING_NOTES, chipFigures, useChipFormat, type ChipAccount, type ChipFigureKey } from '@/modules/chips'
import { Disclosure } from '@/ui/components/Disclosure'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import styles from '../CreditManagementPage.module.css'

/** The four on the strip; the credit reference ("reference only") waits under Insights. */
const STRIP_KEYS: readonly ChipFigureKey[] = ['balance', 'exposure', 'available', 'refPnl']

interface MyChipsStripProps {
  account: ChipAccount | null | undefined
  loading: boolean
  label: string
}

/** A CREDIT agent's five chip figures (the ones ChipFigures shows) on the page grammar: one strip of four segments
 *  and the fifth under an Insights disclosure, closed. The group keeps the label the figures had. */
export function MyChipsStrip({ account, loading, label }: MyChipsStripProps) {
  const format = useChipFormat(account?.currency)
  const pending = loading && !account
  const figures = account ? chipFigures(account, format, true) : []
  const stat = (key: ChipFigureKey) => {
    const figure = figures.find((item) => item.key === key)
    return <Stat key={key} variant="bare" data-figure={key} label={CHIP_FIGURE_LABELS[key]} loading={pending}
      value={figure ? <span className={figure.tone === 'gain' ? styles.gain : figure.tone === 'loss' ? styles.loss : undefined}>{figure.value}</span> : '—'}
      note={figure?.note ?? CHIP_FIGURE_LOADING_NOTES[key]} />
  }
  return (
    <div role="group" aria-label={label} className={styles.figures}>
      <StatStrip label={`${label}: figures`}>{STRIP_KEYS.map(stat)}</StatStrip>
      <Disclosure title="Insights" summary="Credit reference">
        <StatStrip label={`${label}: credit reference`}>{stat('creditReference')}</StatStrip>
      </Disclosure>
    </div>
  )
}
