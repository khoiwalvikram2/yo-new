import { useLayoutEffect, useState, type HTMLAttributes, type PointerEvent, type RefObject } from 'react'

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

export interface ChartNavOptions {
  count: number
  /** The index shown while nothing is picked. */
  fallback: number
  /** The index under the pointer. */
  pick: (e: PointerEvent<HTMLElement>) => number
}

export interface ChartNav {
  sel: number | null
  /** `sel ?? fallback` */
  shown: number
  handlers: Pick<HTMLAttributes<HTMLElement>, 'onPointerMove' | 'onPointerDown' | 'onPointerLeave' | 'onKeyDown' | 'onBlur' | 'tabIndex'>
}

const STEP: Readonly<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1 }

/** One way to read every chart: pointer, touch or the arrow keys pick a point; a mouse leaving, blur or Escape go back. */
export function useChartNav({ count, fallback, pick }: ChartNavOptions): ChartNav {
  const [sel, setSel] = useState<number | null>(null)
  const shown = sel ?? fallback
  const onPointer = (e: PointerEvent<HTMLElement>) => setSel(clamp(pick(e), 0, count - 1))
  return {
    sel,
    shown,
    handlers: {
      tabIndex: 0,
      onPointerMove: onPointer,
      onPointerDown: onPointer,
      // A lifted finger also leaves; only a mouse leaving clears, so a tapped point stays readable.
      onPointerLeave: (e) => {
        if (e.pointerType === 'mouse') setSel(null)
      },
      onKeyDown: (e) => {
        const step = STEP[e.key]
        if (step) {
          e.preventDefault()
          setSel(clamp(shown + step, 0, count - 1))
        } else if (e.key === 'Escape') setSel(null)
      },
      onBlur: () => setSel(null),
    },
  }
}

/** The element's width in CSS px, kept current as it resizes; 0 until it has been laid out. */
export function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const sync = () => setWidth(el.clientWidth)
    sync()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return width
}
