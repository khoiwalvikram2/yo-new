import { useEffect, useState, type RefObject } from 'react'

type FullscreenElement = HTMLElement & { webkitRequestFullscreen?: () => void; mozRequestFullScreen?: () => void; msRequestFullscreen?: () => void }
type FullscreenDocument = Document & { webkitExitFullscreen?: () => void; mozCancelFullScreen?: () => void; msExitFullscreen?: () => void; webkitFullscreenElement?: Element; mozFullScreenElement?: Element; msFullscreenElement?: Element }
const EVENTS = ['fullscreenchange', 'webkitfullscreenchange', 'mozfullscreenchange', 'MSFullscreenChange']

/** Shows one element fullscreen and back, with the vendor-prefixed calls older browsers need. `fullscreen` follows
 *  the browser, so leaving with Escape is seen too. */
export function useElementFullscreen(ref: RefObject<HTMLElement | null>) {
  const [fullscreen, setFullscreen] = useState(false)
  useEffect(() => {
    const sync = () => {
      const doc = document as FullscreenDocument
      const current = document.fullscreenElement || doc.webkitFullscreenElement || doc.mozFullScreenElement || doc.msFullscreenElement
      setFullscreen(Boolean(current) && current === ref.current)
    }
    for (const name of EVENTS) document.addEventListener(name, sync)
    return () => { for (const name of EVENTS) document.removeEventListener(name, sync) }
  }, [ref])
  const toggle = () => {
    const element = ref.current as FullscreenElement | null
    if (!fullscreen && element) {
      if (element.requestFullscreen) void element.requestFullscreen()
      else (element.webkitRequestFullscreen ?? element.mozRequestFullScreen ?? element.msRequestFullscreen)?.call(element)
      setFullscreen(true)
      return
    }
    const doc = document as FullscreenDocument
    if (document.exitFullscreen) void document.exitFullscreen()
    else (doc.webkitExitFullscreen ?? doc.mozCancelFullScreen ?? doc.msExitFullscreen)?.call(doc)
    setFullscreen(false)
  }
  return { fullscreen, toggle }
}
