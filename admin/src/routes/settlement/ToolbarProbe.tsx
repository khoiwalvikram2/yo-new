import { useMemo, useState, type ReactNode } from 'react'
import { Menu } from '@/ui/components/Menu'
import { PageHeaderSlotContext, type PageHeaderSlotValue } from '@/ui/components/pageHeaderSlot'

/**
 * For tests: stands in for the shell's toolbar. A page's PageHeader hands it the title, the second line (the count
 * the page grammar puts there), the meta, the actions and the "…" menu, and it draws them as the toolbar does, so a test
 * can read the second line and open "More actions".
 */
export function ToolbarProbe({ children }: { children: ReactNode }) {
  const [page, setPage] = useState<PageHeaderSlotValue | null>(null)
  const slot = useMemo(() => ({ set: setPage }), [])
  const second = page?.eyebrow ?? page?.sub
  return (
    <PageHeaderSlotContext.Provider value={slot}>
      <header data-testid="toolbar">
        {page?.title ? <h1>{page.title}</h1> : null}
        {second ? <p data-testid="toolbar-sub">{second}</p> : null}
        {page?.meta ? <div data-testid="toolbar-meta">{page.meta}</div> : null}
        {page?.actions}
        {page?.menu ? <Menu trigger={<button type="button">More actions</button>}>{page.menu}</Menu> : null}
      </header>
      {children}
    </PageHeaderSlotContext.Provider>
  )
}
