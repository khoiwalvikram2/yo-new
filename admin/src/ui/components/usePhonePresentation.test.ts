import { afterEach, test } from 'vitest'
import assert from 'node:assert/strict'
import { act, renderHook } from '@testing-library/react'
import { useBreakpoint } from '@/shared/hooks/useBreakpoint'
import { PHONE_MAX, usePhonePresentation } from './usePhonePresentation'

const realMatchMedia = window.matchMedia
const realWidth = window.innerWidth

afterEach(() => {
  Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: realMatchMedia })
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: realWidth })
})

// useBreakpoint keeps MOBILE_MAX to itself, so the agreement is checked on its answer either side of PHONE_MAX.
test('the kit and the app agree on where a phone ends', () => {
  for (const [width, mobile] of [[PHONE_MAX, true], [PHONE_MAX + 1, false]] as const) {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width })
    const { result, unmount } = renderHook(() => useBreakpoint())
    assert.equal(result.current.isMobile, mobile, `${width}px`)
    unmount()
  }
})

test('follows the phone media query as it starts and stops matching', () => {
  const listeners = new Set<() => void>()
  const media = { matches: false, query: '' }
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => {
      media.query = query
      return {
        get matches() { return media.matches },
        media: query,
        addEventListener: (_: string, listener: () => void) => listeners.add(listener),
        removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
      }
    },
  })

  const { result, unmount } = renderHook(() => usePhonePresentation())
  assert.equal(media.query, '(max-width: 639px)')
  assert.equal(result.current, false)

  act(() => {
    media.matches = true
    listeners.forEach((listener) => listener())
  })
  assert.equal(result.current, true)

  unmount()
  assert.equal(listeners.size, 0, 'unmounting stops listening')
})
