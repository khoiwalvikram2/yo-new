export interface KitAudit {
  width: number
  textSizes: number[]
  smallTargets: string[]
  sidewaysScroll: boolean
}

/** Half a pixel of rounding is forgiven. */
export function isTooSmall(width: number, height: number, min: number): boolean {
  return width < min - 0.5 || height < min - 0.5
}

const ICON_CONTROL = 'button, a, [role=button]'

function shown(el: Element): boolean {
  if (el.closest('[hidden]')) return false
  const s = getComputedStyle(el)
  return s.display !== 'none' && s.visibility !== 'hidden'
}

function describe(el: Element): string {
  const label = el.getAttribute('aria-label') ?? el.getAttribute('title') ?? ''
  return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${label ? ` "${label}"` : ''}`
}

/** Measure what the page really draws: the text sizes in use and any icon-only control under `minTarget`. */
export function auditPage(root: HTMLElement, minTarget: number): KitAudit {
  const sizes = new Set<number>()
  const smallTargets: string[] = []
  for (const el of root.querySelectorAll('*')) {
    if (!shown(el)) continue
    const hasText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())
    if (hasText) sizes.add(parseFloat(getComputedStyle(el).fontSize))
    if (el.matches(ICON_CONTROL) && !el.textContent?.trim()) {
      const { width, height } = el.getBoundingClientRect()
      if (width + height > 0 && isTooSmall(width, height, minTarget)) smallTargets.push(`${describe(el)} ${Math.round(width)}x${Math.round(height)}`)
    }
  }
  const doc = document.documentElement
  return {
    width: window.innerWidth,
    textSizes: [...sizes].filter((n) => !Number.isNaN(n)).sort((a, b) => a - b),
    smallTargets,
    sidewaysScroll: doc.scrollWidth > doc.clientWidth + 1,
  }
}
