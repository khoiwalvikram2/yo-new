import { Tv, BarChart3, History, ChevronDown, Power } from 'lucide-react'
import type { EventDetails, Bet } from './types'
import BetHistoryTimeline from './BetHistoryTimeline'
import { betsForEvent } from './eventBets'
import { useState } from 'react'
import { useAuth } from '@/lib/auth'
import { getScoreboardUrl, buildLiveTvUrl } from '@/lib/sportsStreamUrls'
import { useAppSettings } from '@/lib/app-settings'
import LiveScoreCard from './LiveScoreCard'
import { useScoreTv } from './useScoreTv'
import ScoreTvLoginPrompt from './ScoreTvLoginPrompt'

interface EventSidebarProps {
  event: EventDetails
  myBets: Bet[]
  analyticsData?: unknown
  /** The side column is hidden (below 1280px, where MobileScoreTvTabs shows instead): no score polling, no stream. */
  offscreen?: boolean
}

const toggleClass = (on: boolean, wide = true) =>
  `${wide ? 'flex-1 px-4' : 'flex-none w-10 px-0 flex items-center justify-center'} relative z-10 py-2 text-xs font-semibold transition-colors duration-300 rounded-[5px] ${
    on
      ? 'bg-[color:var(--brand-primary)] text-[color:var(--mb-on-red)] shadow-lg'
      : 'text-[color:var(--ds-color-slate-400)] hover:text-[color:var(--ds-color-slate-100)]'
  }`

export default function EventSidebar({ 
  event, 
  myBets, 
  offscreen = false,
}: EventSidebarProps) {
  const { isAuthenticated } = useAuth()
  const { parsedSettings } = useAppSettings()
  const [isScoreExpanded, setIsScoreExpanded] = useState(true)
  const [isMyBetsExpanded, setIsMyBetsExpanded] = useState(true)
  const betCount = betsForEvent(myBets, event.eventId || event.id || '').length
  // Tabs always visible; real URLs only for grandwinn-com — others get blank/placeholder
  const urlEnabled = parsedSettings.features.liveTvAndScoreCardEnabled === true
  // Prefer provider eventCode for score/TV embeds; internal ids often fail on third-party APIs.
  const eventId = (
    (event.eventCode != null ? String(event.eventCode) : '') ||
    event.eventId ||
    event.id
  ).trim()
  // Live score from the server's scorecard proxy (owner 2026-12-17) in place of the grandwinn-com iframe.
  const scorecardEnabled = parsedSettings.features.liveScorecardEnabled === true && Boolean(eventId)
  const scoreboardUrl = urlEnabled ? getScoreboardUrl(eventId) : ''
  // Live TV only from the server's LIVE_TV_URL (owner 2026-12-17: d3.ullu7.com; the old TV links were removed).
  const liveTvUrl = buildLiveTvUrl(parsedSettings.features.liveTvUrl, eventId)
  // Owner 2026-12-18: a guest gets a log-in note with a Login now button; signed in, the scorecard is open by default
  // (TV when the site has TV but no scorecard), Live TV opens above it, and the button on the right switches both.
  const { open, both, signedIn, login, toggleScore, toggleTv, toggleBoth } = useScoreTv({
    hasScore: scorecardEnabled || Boolean(eventId && scoreboardUrl),
    hasTv: Boolean(eventId && liveTvUrl),
  })
  const showTv = signedIn && open.tv && !offscreen
  const showScore = signedIn && open.score && !offscreen

  return (
    <div className="w-full space-y-4">
      {/* Score & TV Section - tabs always shown; iframe URLs only for grandwinn-com */}
      <div className="pb-4 transition-all duration-200">
        <button
          onClick={() => setIsScoreExpanded(!isScoreExpanded)}
          className="w-full px-0 py-2 flex items-center justify-between border-b border-[color:var(--ds-color-slate-600)] transition-colors"
        >
        <div className="flex items-center gap-2">
          <Tv className="h-4 w-4 text-[color:var(--brand-primary)]" />
            <span className="font-semibold text-sm text-[color:var(--ds-color-slate-100)]">Score & TV</span>
        </div>
          <ChevronDown 
            className={`h-4 w-4 text-[color:var(--ds-color-slate-400)] transition-transform duration-300 ${
              isScoreExpanded ? 'rotate-180' : ''
            }`}
          />
        </button>
        
        <div 
          className={`transition-all duration-300 ease-in-out ${
            isScoreExpanded ? 'max-h-[1400px] opacity-100' : 'max-h-0 opacity-0'
          } overflow-hidden`}
        >
          <div className="pt-3 pb-4">
        <div className="flex gap-1 p-1 bg-[color:var(--ds-color-slate-750)] rounded-[5px] mb-4">
          <button type="button" onClick={toggleScore} aria-pressed={open.score} className={toggleClass(open.score)}>
            <div className="flex items-center justify-center gap-1.5">
              <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Scorecard</span>
            </div>
          </button>
          <button type="button" onClick={toggleTv} aria-pressed={open.tv} className={toggleClass(open.tv)}>
            <div className="flex items-center justify-center gap-1.5">
              <Tv className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Live TV</span>
            </div>
          </button>
          <button
            type="button"
            onClick={toggleBoth}
            aria-pressed={both}
            aria-label="Scorecard and Live TV"
            title="Scorecard and Live TV on / off"
            className={toggleClass(both, false)}
          >
            <Power className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {!signedIn && !offscreen && <ScoreTvLoginPrompt open={open} onLogin={login} />}

        {(showTv || showScore) && (
          <div className="space-y-3">
            {showTv && (eventId && liveTvUrl ? (
              <div className="aspect-video rounded-[5px] overflow-hidden border border-[color:var(--ds-color-slate-600)] bg-[color:var(--ds-color-slate-750)]">
                <iframe
                  title="Live TV"
                  src={liveTvUrl}
                  className="w-full h-full min-h-[200px]"
                  allowFullScreen
                  allow="autoplay; fullscreen; encrypted-media"
                />
              </div>
            ) : (
              <div className="aspect-video rounded-[5px] bg-[color:var(--ds-color-slate-750)] border border-[color:var(--ds-color-slate-600)] flex items-center justify-center">
                <div className="text-center p-4">
                  <Tv className="h-10 w-10 mx-auto mb-2 text-[color:var(--brand-primary)]" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-[color:var(--ds-color-slate-100)] mb-1">Live TV</h3>
                  <p className="text-[11px] text-[color:var(--ds-color-slate-450)]">{eventId ? 'Not available for this site.' : 'Event ID required to load stream.'}</p>
                </div>
              </div>
            ))}
            {showScore && (scorecardEnabled ? (
              <LiveScoreCard eventCode={eventId} />
            ) : eventId && scoreboardUrl ? (
              <div className="rounded-[5px] overflow-hidden border border-[color:var(--ds-color-slate-600)] bg-[color:var(--ds-color-slate-750)]">
                <iframe
                  title="Live Score"
                  src={scoreboardUrl}
                  className="w-full min-h-[250px]"
                  allowFullScreen
                  allow="fullscreen"
                />
              </div>
            ) : (
              <div className="rounded-[5px] min-h-[250px] bg-[color:var(--ds-color-slate-750)] border border-[color:var(--ds-color-slate-600)] flex items-center justify-center">
                <div className="text-center p-4">
                  <BarChart3 className="h-10 w-10 mx-auto mb-2 text-[color:var(--brand-primary)]" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-[color:var(--ds-color-slate-100)] mb-1">Scorecard</h3>
                  <p className="text-[11px] text-[color:var(--ds-color-slate-450)]">Not available for this site.</p>
                </div>
              </div>
            ))}
          </div>
        )}
          </div>
        </div>
      </div>

      {/* My Bets Section - no outer box */}
      {isAuthenticated && (
        <div className="pb-4 transition-all duration-200">
          <button
            onClick={() => setIsMyBetsExpanded(!isMyBetsExpanded)}
            className="w-full px-0 py-2 flex items-center justify-between border-b border-[color:var(--ds-color-slate-600)] transition-colors"
          >
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-[color:var(--brand-primary)]" />
              <span className="font-semibold text-sm text-[color:var(--ds-color-slate-100)]">My Bets</span>
              {betCount > 0 && (
                <span className="w-5 h-5 rounded-[5px] bg-[color:var(--mb-red-bg)] text-[color:var(--mb-red-ink)] text-[10px] font-bold flex items-center justify-center">
                  {betCount}
                </span>
              )}
            </div>
            <ChevronDown 
              className={`h-4 w-4 text-[color:var(--ds-color-slate-400)] transition-transform duration-300 ${
                isMyBetsExpanded ? 'rotate-180' : ''
              }`}
            />
          </button>
          
          <div 
            className={`transition-all duration-300 ease-in-out ${
              isMyBetsExpanded ? 'max-h-[600px] opacity-100' : 'max-h-0 opacity-0'
            } overflow-hidden`}
          >
            <div className="pt-3 pb-4">
              <BetHistoryTimeline 
                bets={myBets} 
                eventId={event.eventId || event.id || ''} 
              />
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
