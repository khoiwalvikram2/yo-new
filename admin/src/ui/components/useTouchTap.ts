import { useRef, type PointerEvent, type TouchEvent } from 'react'

/** How far a finger may travel, in CSS px, and still tap; further, it scrolled or slid off. */
const TAP_SLOP = 10

export interface TouchTapHandlers {
  onPointerDown: (event: PointerEvent<HTMLElement>) => void
  onPointerUp: (event: PointerEvent<HTMLElement>) => void
  onPointerCancel: (event: PointerEvent<HTMLElement>) => void
  onTouchEnd: (event: TouchEvent<HTMLElement>) => void
}

/**
 * Takes a finger's tap on an element away from the browser and runs `onTap` instead: Select uses it so a
 * tap on its native <select> (or on the label, which would focus it) opens the kit list, not the phone's
 * picker.
 *
 * The tap is told from a scroll with pointer events: a touch the browser cancels (it began to scroll) or
 * that lifts more than TAP_SLOP from where it went down does not count, and is left alone. A tap is taken
 * on its touchend: cancelling that stops the click and the mouse events the browser would derive from the
 * touch, and with them the focus and the native picker (a cancelled pointerdown does not stop the click,
 * and cancelling the touch's start would stop the page scrolling). Spread the handlers on every element
 * the tap may land on; they share one tap. While `enabled` is false every touch is left to the browser.
 */
export function useTouchTap(onTap: () => void, enabled = true): TouchTapHandlers {
  const down = useRef<{ id: number; x: number; y: number } | null>(null)
  const tapped = useRef(false)

  return {
    onPointerDown(event) {
      tapped.current = false
      down.current =
        event.pointerType === 'touch' && event.isPrimary
          ? { id: event.pointerId, x: event.clientX, y: event.clientY }
          : null
    },
    onPointerUp(event) {
      const start = down.current
      down.current = null
      tapped.current =
        start !== null &&
        start.id === event.pointerId &&
        Math.hypot(event.clientX - start.x, event.clientY - start.y) <= TAP_SLOP
    },
    onPointerCancel() {
      down.current = null
      tapped.current = false
    },
    onTouchEnd(event) {
      if (!tapped.current) return
      tapped.current = false
      if (!enabled || event.defaultPrevented || !event.cancelable) return
      event.preventDefault()
      onTap()
    },
  }
}
