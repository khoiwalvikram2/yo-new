import { useSyncExternalStore } from 'react'

/** The widest phone, in CSS px. The app's useBreakpoint draws the same line (usePhonePresentation.test.ts). */
export const PHONE_MAX = 639

const QUERY = `(max-width: ${PHONE_MAX}px)`
const media = () => (typeof window === 'undefined' || typeof window.matchMedia !== 'function' ? null : window.matchMedia(QUERY))

function subscribe(onChange: () => void) {
  const list = media()
  list?.addEventListener('change', onChange)
  return () => list?.removeEventListener('change', onChange)
}

/** True while the viewport is a phone's: pickers and menus then open as a bottom Sheet instead of a popover. */
export function usePhonePresentation(): boolean {
  return useSyncExternalStore(subscribe, () => media()?.matches ?? false, () => false)
}

/** The title a Sheet takes from the control that opened it, when nothing names it: its aria-label, else its text. */
export const sheetTitleFor = (trigger: Element | null) =>
  trigger?.getAttribute('aria-label') || trigger?.textContent?.trim() || ''
