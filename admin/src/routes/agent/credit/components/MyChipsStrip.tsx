import { AGENT_FIGURE_KEYS, CHIP_FIGURE_LABELS, CHIP_FIGURE_LOADING_NOTES, chipFigures, useChipFormat, type ChipAccount, type ChipFigureKey } from '@/modules/chips'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import styles from '../CreditManagementPage.module.css'

interface MyChipsStripProps {
  account: ChipAccount | null | undefined
  loading: boolean
  label: string
}

/** A CREDIT agent's four chip figures (Balance, Exposure, Available, Unsettled P/L) as one strip on the page
 *  grammar. The group keeps the label the figures had. */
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
      <StatStrip label={`${label}: figures`}>{AGENT_FIGURE_KEYS.map(stat)}</StatStrip>
    </div>
  )
}
