import { useState } from 'react'
import { CasinoDashboard } from './CasinoDashboard'
import { CasinoStatsCards } from './components/CasinoStatsCards'
import { RBACGuard } from '@/shared/core/RBACGuard'
import { usePageEyebrow } from '@/shell/PageEyebrowContext'
import { Page } from '@/ui/components/Page'
import { PageHeader } from '@/ui/components/PageHeader'
import { countLine } from '../casinoFormat'
import styles from './ManagementPage.module.css'

export default function ManagementPage() {
  return (
    <RBACGuard required={[{ domain: 'casino.management', actions: ['view'] }]}>
      <ManagementPageContent />
    </RBACGuard>
  )
}

function ManagementPageContent() {
  const eyebrow = usePageEyebrow()
  const [total, setTotal] = useState<number>()
  return (
    <Page maxWidth="wide">
      {/* The games count is the toolbar's second line; the games card repeats neither it nor the title. */}
      <PageHeader title="Casino management" sub={countLine(eyebrow, total, 'game', 'games')} />
      <div className={styles.page}>
        <CasinoStatsCards />
        <CasinoDashboard onTotalChange={setTotal} />
      </div>
    </Page>
  )
}
