import { useState } from 'react'
import { useAuth } from '@/lib/auth'

export interface ScoreTvOpen {
  score: boolean
  tv: boolean
}

const CLOSED: ScoreTvOpen = { score: false, tv: false }

/**
 * Which of the scorecard and Live TV are open on the event page (owner 2026-12-18, gamx + asiasport247). A guest sees
 * neither: every button asks to log in instead. Signed in, the scorecard is open by default (Live TV instead when the
 * site has TV but no scorecard, nothing when it has neither). Live TV and the scorecard turn on and off on their own, so
 * both can be open at once; the both-button switches the two together: both on turns both off, anything else both on.
 */
export function useScoreTv({ hasScore, hasTv }: { hasScore: boolean; hasTv: boolean }) {
  const { isAuthenticated, openAuthModal } = useAuth()
  const [picked, setPicked] = useState<ScoreTvOpen | null>(null)

  const open: ScoreTvOpen = !isAuthenticated ? CLOSED : picked ?? { score: hasScore, tv: !hasScore && hasTv }
  const both = open.score && open.tv

  const choose = (next: ScoreTvOpen) => {
    if (!isAuthenticated) {
      openAuthModal('login')
      return
    }
    setPicked(next)
  }

  return {
    open,
    both,
    toggleScore: () => choose({ ...open, score: !open.score }),
    toggleTv: () => choose({ ...open, tv: !open.tv }),
    toggleBoth: () => choose({ score: !both, tv: !both }),
  }
}
