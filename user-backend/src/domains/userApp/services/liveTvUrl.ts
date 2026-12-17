/**
 * Live TV for the event page (owner 2026-12-17, asiasport247). LIVE_TV_URL in this server's .env turns it on for its
 * sites; the player panel puts the event code in place of {eventId}, e.g.
 * LIVE_TV_URL=https://livetv.diamondcricketid.com/tvtest?eventid={eventId}
 * Unset, or not an http(s) URL, means no TV (null).
 */
export function liveTvUrlSetting(env: { LIVE_TV_URL?: string } = process.env): string | null {
  const value = typeof env.LIVE_TV_URL === 'string' ? env.LIVE_TV_URL.trim() : ''
  if (!value) return null
  try {
    const { protocol } = new URL(value)
    return protocol === 'https:' || protocol === 'http:' ? value : null
  } catch {
    return null
  }
}
