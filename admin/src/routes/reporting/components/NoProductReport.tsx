import { IconBan } from '@tabler/icons-react'
import { usePageEyebrow } from '@/shell/PageEyebrowContext'
import { EmptyState } from '@/ui/components/EmptyState'
import { Page } from '@/ui/components/Page'
import { PageHeader } from '@/ui/components/PageHeader'
import { strokeFor } from '@/ui/components/icons'

/** A product report whose every product is switched off for the whitelabel (owner 2026-12-10). */
export function NoProductReport({ title }: { title: string }) {
  const pageEyebrow = usePageEyebrow()
  return (
    <Page maxWidth="wide">
      <PageHeader eyebrow={pageEyebrow} title={title} />
      <EmptyState
        title="No betting product is on"
        description="The products this report covers are switched off for this site."
        icon={<IconBan size={20} stroke={strokeFor(20)} />}
      />
    </Page>
  )
}
