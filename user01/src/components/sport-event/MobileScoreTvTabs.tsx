import { BarChart3, Tv, ChevronDown, Power } from 'lucide-react'
import { getScoreboardUrl, buildLiveTvUrl } from '@/lib/sportsStreamUrls'
import { useAppSettings } from '@/lib/app-settings'
import LiveScoreCard from './LiveScoreCard'
import { useScoreTv } from './useScoreTv'
import ScoreTvLoginPrompt from './ScoreTvLoginPrompt'

interface MobileScoreTvTabsProps {
  eventId: string
}

const tabClass = (on: boolean, wide = true) =>
  `${wide ? 'flex-1 px-4' : 'flex-none w-11 px-0'} flex items-center justify-center gap-2 py-2.5 text-xs font-semibold transition-all duration-200 border-b-2 ${
    on
      ? 'border-[color:var(--brand-primary)] text-[color:var(--brand-primary)] bg-[color:var(--brand-primary)]/10'
      : 'border-transparent text-[color:var(--ds-color-slate-400)] hover:text-[color:var(--ds-color-slate-200)]'
  }`

/**
 * Phone Scorecard / Live TV (owner 2026-12-18): a guest gets a log-in note with a Login now button; signed in, the
 * scorecard is open by default, Live TV opens above it, and the button on the right switches both together (useScoreTv).
 */
export default function MobileScoreTvTabs({ eventId }: MobileScoreTvTabsProps) {
  const { parsedSettings } = useAppSettings()
  // Tabs always visible; real URLs only for grandwinn-com — others get blank/placeholder
  const urlEnabled = parsedSettings.features.liveTvAndScoreCardEnabled === true
  // Live score from the server's scorecard proxy (owner 2026-12-17) in place of the grandwinn-com iframe.
  const scorecardEnabled = parsedSettings.features.liveScorecardEnabled === true
  const scoreboardUrl = urlEnabled ? getScoreboardUrl(eventId) : ''
  // Live TV only from the server's LIVE_TV_URL (owner 2026-12-17: d3.ullu7.com; the old TV links were removed).
  const liveTvUrl = buildLiveTvUrl(parsedSettings.features.liveTvUrl, eventId)
  const { open, both, signedIn, login, toggleScore, toggleTv, toggleBoth } = useScoreTv({
    hasScore: scorecardEnabled || Boolean(scoreboardUrl),
    hasTv: Boolean(liveTvUrl),
  })

  if (!eventId) return null

  return (
    <div className="xl:hidden">
      <div className="rounded-[5px] border border-[color:var(--ds-color-slate-600)] bg-[color:var(--ds-color-slate-800)] overflow-hidden">
        <div className="flex">
          <button type="button" onClick={toggleScore} aria-pressed={open.score} className={tabClass(open.score)}>
            <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Scorecard</span>
            <ChevronDown aria-hidden="true" className={`h-3 w-3 transition-transform duration-300 ${open.score ? 'rotate-180' : ''}`} />
          </button>
          <div className="w-px bg-[color:var(--ds-color-slate-600)]" />
          <button type="button" onClick={toggleTv} aria-pressed={open.tv} className={tabClass(open.tv)}>
            <Tv className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Live TV</span>
            <ChevronDown aria-hidden="true" className={`h-3 w-3 transition-transform duration-300 ${open.tv ? 'rotate-180' : ''}`} />
          </button>
          <div className="w-px bg-[color:var(--ds-color-slate-600)]" />
          <button
            type="button"
            onClick={toggleBoth}
            aria-pressed={both}
            aria-label="Scorecard and Live TV"
            title="Scorecard and Live TV on / off"
            className={tabClass(both, false)}
          >
            <Power className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {!signedIn && (open.tv || open.score) && (
          <div className="p-2">
            <ScoreTvLoginPrompt open={open} onLogin={login} />
          </div>
        )}

        {signedIn && (open.tv || open.score) && (
          <div className="p-2 space-y-2">
            {open.tv && (liveTvUrl ? (
              <div className="aspect-video rounded-[5px] overflow-hidden border border-[color:var(--ds-color-slate-600)] bg-[color:var(--ds-color-slate-750)]">
                <iframe
                  title="Live TV"
                  src={liveTvUrl}
                  className="w-full h-full min-h-[180px]"
                  allowFullScreen
                  allow="autoplay; fullscreen; encrypted-media"
                />
              </div>
            ) : (
              <div className="aspect-video rounded-[5px] bg-[color:var(--ds-color-slate-750)] border border-[color:var(--ds-color-slate-600)] flex items-center justify-center">
                <div className="text-center p-4">
                  <Tv className="h-8 w-8 mx-auto mb-2 text-[color:var(--ds-color-slate-450)]" aria-hidden="true" />
                  <p className="text-[11px] text-[color:var(--ds-color-slate-450)]">Stream not available</p>
                </div>
              </div>
            ))}
            {open.score && (scorecardEnabled ? (
              <LiveScoreCard eventCode={eventId} />
            ) : scoreboardUrl ? (
              <div className="aspect-video rounded-[5px] overflow-hidden border border-[color:var(--ds-color-slate-600)] bg-[color:var(--ds-color-slate-750)]">
                <iframe
                  title="Live Score"
                  src={scoreboardUrl}
                  className="w-full h-full min-h-[180px]"
                  allowFullScreen
                  allow="fullscreen"
                />
              </div>
            ) : (
              <div className="aspect-video rounded-[5px] bg-[color:var(--ds-color-slate-750)] border border-[color:var(--ds-color-slate-600)] flex items-center justify-center">
                <div className="text-center p-4">
                  <BarChart3 className="h-8 w-8 mx-auto mb-2 text-[color:var(--ds-color-slate-450)]" aria-hidden="true" />
                  <p className="text-[11px] text-[color:var(--ds-color-slate-450)]">Scorecard not available</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
