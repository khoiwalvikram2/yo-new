import { IconAlertTriangle } from '@tabler/icons-react'
import { Button } from '@/ui/components/Button'
import { Notice } from '@/ui/components/Notice'
import { Stat } from '@/ui/components/Stat'
import { StatStrip } from '@/ui/components/StatStrip'
import { strokeFor } from '@/ui/components/icons'
import {
  ERRORS_NOTE,
  formatLastJobComplete,
  formatNextRunLocal,
  lastJobNote,
  missingDaysNote,
  nextRunNote,
  type SnapshotHealthSummary,
} from '../snapshotHealthModel'

export type { SnapshotHealthSummary } from '../snapshotHealthModel'

/* The pipeline's four figures as one strip without icons (the page grammar); its status word is the
   toolbar's meta (SnapshotHealthPage). The wrapper carries aria-busy while the first answer is out. */
export function SnapshotHealthSummaryCards({
  summary,
  loading,
  error,
  onRetry,
}: {
  summary?: SnapshotHealthSummary | null
  loading: boolean
  /** The summary query's failure; shown only when there is no summary to show. */
  error?: string | null
  onRetry?: () => void
}) {
  // Until the first answer the strip keeps its layout; the hidden notes are fillers shaped like the loaded ones.
  if (loading && !summary) {
    return (
      <div aria-busy="true">
        <StatStrip label="Pipeline status">
          <Stat variant="bare" label="Next daily run (local)" value={null} note="TZ · cron local" loading />
          <Stat variant="bare" label="Errors (24h)" value={null} note={ERRORS_NOTE} loading />
          <Stat variant="bare" label="Missing snapshot days" value={null} note="Lookback · daily window" loading />
          <Stat variant="bare" label="Last job complete" value={null} note="Health cron" loading />
        </StatStrip>
      </div>
    )
  }

  if (!summary) {
    if (!error) return null
    return (
      <Notice
        tone="error"
        icon={<IconAlertTriangle size={18} stroke={strokeFor(18)} />}
        title="Pipeline status could not be loaded"
        action={onRetry ? <Button size="sm" onClick={onRetry}>Retry</Button> : undefined}
      >
        {error}
      </Notice>
    )
  }

  return (
    <div>
      <StatStrip label="Pipeline status">
        <Stat
          variant="bare"
          label="Next daily run (local)"
          value={formatNextRunLocal(summary.nextRunAtIso, summary.snapshotTimezone)}
          note={nextRunNote(summary)}
        />
        <Stat variant="bare" label="Errors (24h)" value={summary.errorsLast24h} note={ERRORS_NOTE} />
        <Stat variant="bare" label="Missing snapshot days" value={summary.missingDaysCount} note={missingDaysNote(summary)} />
        <Stat
          variant="bare"
          label="Last job complete"
          value={formatLastJobComplete(summary.lastJobCompleteAt)}
          note={lastJobNote(summary)}
        />
      </StatStrip>
    </div>
  )
}
