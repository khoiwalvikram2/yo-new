import { useState, type HTMLAttributes, type PointerEvent } from 'react'
import { clamp } from './useWidth'

export interface ChartNavOptions {
  count: number
  /** The index shown while nothing is picked. */
  fallback: number
  /** The index under the pointer. */
  pick: (e: PointerEvent<HTMLElement>) => number
}

export interface ChartNav {
  sel: number | null
  /** `sel ?? fallback`, held to the points there are (0 when there are none). */
  shown: number
  /** True while the pick came from an arrow key: only those are read out, so a pointer sweep or new data stays quiet. */
  byKey: boolean
  handlers: Pick<HTMLAttributes<HTMLElement>, 'onPointerMove' | 'onPointerDown' | 'onPointerLeave' | 'onKeyDown' | 'onBlur' | 'tabIndex'>
}

const STEP: Readonly<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1 }

/** One way to read every chart: pointer, touch or the arrow keys pick a point; a mouse leaving, blur or Escape go back. */
export function useChartNav({ count, fallback, pick }: ChartNavOptions): ChartNav {
  const [picked, setPicked] = useState<{ i: number; byKey: boolean } | null>(null)
  const last = Math.max(0, count - 1)
  const shown = clamp(picked?.i ?? fallback, 0, last)
  const onPointer = (e: PointerEvent<HTMLElement>) => {
    const i = pick(e)
    if (Number.isFinite(i)) setPicked({ i: clamp(i, 0, last), byKey: false })
  }
  const clear = () => setPicked(null)
  return {
    sel: picked?.i ?? null,
    shown,
    byKey: picked?.byKey ?? false,
    handlers: {
      tabIndex: 0,
      onPointerMove: onPointer,
      onPointerDown: onPointer,
      // A lifted finger also leaves; only a mouse leaving clears, so a tapped point stays readable.
      onPointerLeave: (e) => {
        if (e.pointerType === 'mouse') clear()
      },
      onKeyDown: (e) => {
        const step = STEP[e.key]
        if (step) {
          e.preventDefault()
          setPicked({ i: clamp(shown + step, 0, last), byKey: true })
        } else if (e.key === 'Escape') clear()
      },
      onBlur: clear,
    },
  }
}
