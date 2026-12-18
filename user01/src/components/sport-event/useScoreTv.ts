import { useState } from 'react'
import { useAuth } from '@/lib/auth'

export interface ScoreTvOpen {
  score: boolean
  tv: boolean
}

const CLOSED: ScoreTvOpen = { score: false, tv: false }

/**
 * Which of the scorecard and Live TV are open on the event page (owner 2026-12-18, gamx + asiasport247). A guest starts
 * with both shut; what they open shows a log-in note (ScoreTvLoginPrompt), never the score or the stream, and stays open
 * once they log in. Signed in, the scorecard is open by default (Live TV instead when the site has TV but no scorecard,
 * nothing when it has neither). Live TV and the scorecard turn on and off on their own, so both can be open at once; the
 * both-button switches the two together: both on turns both off, anything else turns both on.
 */
export function useScoreTv({ hasScore, hasTv }: { hasScore: boolean; hasTv: boolean }) {
  const { isAuthenticated, openAuthModal } = useAuth()
  const [picked, setPicked] = useState<ScoreTvOpen | null>(null)

  const open: ScoreTvOpen = picked ?? (isAuthenticated ? { score: hasScore, tv: !hasScore && hasTv } : CLOSED)
  const both = open.score && open.tv

  return {
    open,
    both,
    signedIn: isAuthenticated,
    login: () => openAuthModal('login'),
    toggleScore: () => setPicked({ ...open, score: !open.score }),
    toggleTv: () => setPicked({ ...open, tv: !open.tv }),
    toggleBoth: () => setPicked({ score: !both, tv: !both }),
  }
}
