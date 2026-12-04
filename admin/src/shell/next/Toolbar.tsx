import type { PageHeaderSlotValue } from '@/ui/components/pageHeaderSlot'

export interface ToolbarProps {
  /** the page's title and actions, handed over by its PageHeader; null while a page has none */
  page: PageHeaderSlotValue | null
}

/** Stub: the toolbar task replaces this file. */
export function Toolbar({ page }: ToolbarProps) {
  return <header>{page?.title}</header>
}
