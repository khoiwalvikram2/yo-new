import { createContext, useContext, type ReactNode } from 'react'

/** What a page's PageHeader hands to the shell's toolbar when the shell offers a slot. */
export interface PageHeaderSlotValue {
  title: ReactNode
  eyebrow?: ReactNode
  sub?: ReactNode
  meta?: ReactNode
  actions?: ReactNode
  /** The page's secondary actions as MenuItems (Refresh, Export...), shown first in the toolbar's "…" menu. */
  menu?: ReactNode
}

/** Offered by a shell that draws the page title itself (the new toolbar). Absent: PageHeader draws its own head. */
export interface PageHeaderSlot {
  set: (value: PageHeaderSlotValue | null) => void
}

export const PageHeaderSlotContext = createContext<PageHeaderSlot | null>(null)

export function usePageHeaderSlot(): PageHeaderSlot | null {
  return useContext(PageHeaderSlotContext)
}
