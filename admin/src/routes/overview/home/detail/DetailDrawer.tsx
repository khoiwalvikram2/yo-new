import type { DateRangePreset } from '@/state/dashboardStore'
import type { OverviewData } from '../useOverviewData'
import type { OverviewGates } from '../overviewGates'
import type { Bucket } from '../paceModel'
import type { DetailKey } from './detailKeys'

/* Placeholder: the details drawer is built on its own branch and replaces this file. */
export interface DetailDrawerProps {
  openKey: DetailKey | null
  onClose: () => void
  data: OverviewData
  gates: OverviewGates
  dateRange: { dateFrom: string; dateTo: string }
  bucket: Bucket
  preset: DateRangePreset
}

export function DetailDrawer(_: DetailDrawerProps) {
  return null
}
