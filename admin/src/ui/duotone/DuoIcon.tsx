import { createElement, type SVGProps } from 'react'
import { SOLAR, type SolarName } from './solarData'

export interface DuoIconProps extends Omit<SVGProps<SVGSVGElement>, 'name' | 'stroke'> {
  name: SolarName
  /** px; @default 20 */
  size?: number | string
  /** Ignored: a filled duotone icon has no stroke. Accepted so it can stand in for a Tabler icon. */
  stroke?: number | string
}

/** A Solar bold-duotone icon (the owner's pick of 2026-12-16). Decorative: it inherits the text colour, the
 *  light half drawn at half opacity, and is hidden from assistive tech unless an aria-label is passed. */
export function DuoIcon({ name, size = 20, stroke, ...rest }: DuoIconProps) {
  void stroke // taken off so it never reaches the <svg>
  const labelled = rest['aria-label'] !== undefined
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="currentColor"
      focusable="false"
      aria-hidden={labelled ? undefined : true}
      role={labelled ? 'img' : undefined}
      {...rest}
    >
      {SOLAR[name].map(([tag, attrs], i) => createElement(tag, { key: i, ...attrs }))}
    </svg>
  )
}
