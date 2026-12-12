import { IconBan } from '@tabler/icons-react'
import { usePageEyebrow } from '@/shell/PageEyebrowContext'
import { EmptyState } from '@/ui/components/EmptyState'
import { Page } from '@/ui/components/Page'
import { PageHeader } from '@/ui/components/PageHeader'
import { strokeFor } from '@/ui/components/icons'

/**
 * Game bundles while every betting product is switched off for the whitelabel (owner 2026-12-10). Bonuses off is the
 * shell's ModuleOffGuard: /bonuses belongs to that module.
 */
export function BundlesOffNotice() {
  const eyebrow = usePageEyebrow()
  return (
    <Page>
      <PageHeader title="Bundles" eyebrow={eyebrow} />
      <EmptyState
        title="No betting product is on"
        description="Bundles hold the games of Sports, Casino or Matka, and all three are switched off for this site."
        icon={<IconBan size={20} stroke={strokeFor(20)} />}
      />
    </Page>
  )
}
