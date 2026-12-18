import { Lock } from 'lucide-react'
import type { ScoreTvOpen } from './useScoreTv'

const MESSAGES = {
  score: 'Please log in to follow the live scorecard for this match.',
  tv: 'Please log in to watch this match on Live TV.',
  both: 'Please log in to watch Live TV and follow the live scorecard for this match.',
} as const

/**
 * What a guest sees when they open the scorecard or Live TV (owner 2026-12-18): the panel opens on a note and a Login now
 * button, never on the score or the stream. One note when both are open.
 */
export default function ScoreTvLoginPrompt({ open, onLogin }: { open: ScoreTvOpen; onLogin: () => void }) {
  if (!open.score && !open.tv) return null
  const kind = open.score && open.tv ? 'both' : open.tv ? 'tv' : 'score'
  return (
    <div className="score-tv-login flex flex-col items-center gap-3 px-4 py-6 text-center rounded-[5px] border border-[color:var(--ds-color-slate-600)] bg-[color:var(--ds-color-slate-750)]">
      <span className="grid h-10 w-10 place-items-center [--ui-radius:50%] bg-[color:var(--brand-primary)]/15 text-[color:var(--brand-primary)]">
        <Lock className="h-5 w-5" aria-hidden="true" />
      </span>
      <p className="max-w-[280px] text-[13px] font-semibold leading-snug text-[color:var(--ds-color-slate-100)]">{MESSAGES[kind]}</p>
      <button
        type="button"
        onClick={onLogin}
        className="px-6 py-2 text-xs font-bold rounded-[5px] bg-[color:var(--brand-primary)] text-[color:var(--mb-on-red)] hover:opacity-90 transition-opacity"
      >
        Login now
      </button>
    </div>
  )
}
