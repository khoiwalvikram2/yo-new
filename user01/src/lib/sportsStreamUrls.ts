/**
 * Score card iframe (grandwinn-com only, parsedSettings.features.liveTvAndScoreCardEnabled) and the Live TV URL.
 *
 * Score card API: https://tv.tresting.com/lnt.php?eventid={eventId}
 * Live TV: the server's LIVE_TV_URL (app setting liveTvUrl), e.g. https://d3.ullu7.com/embed/{eventId} (owner 2026-12-17;
 * the old TV links were removed).
 */

export const SCOREBOARD_BASE_URL = 'https://tv.tresting.com/lnt.php'

/** Score card iframe URL – query param: eventid (exact API spec). Use only when liveTvAndScoreCardEnabled is true. */
export function getScoreboardUrl(eventId: string): string {
  const id = typeof eventId === 'string' ? eventId.trim() : ''
  if (!id) return ''
  return `${SCOREBOARD_BASE_URL}?eventid=${encodeURIComponent(id)}`
}

/**
 * Live TV from the server's LIVE_TV_URL (app setting `liveTvUrl`, owner 2026-12-17): the event code goes in place of
 * {eventId}, or becomes the last path segment when the URL has none. Example: https://d3.ullu7.com/embed/{eventId}
 */
export function buildLiveTvUrl(template: string | null | undefined, eventId: string): string {
  const base = typeof template === 'string' ? template.trim() : ''
  const id = typeof eventId === 'string' ? eventId.trim() : ''
  if (!base || !id) return ''
  const value = encodeURIComponent(id)
  if (base.includes('{eventId}')) return base.split('{eventId}').join(value)
  return `${base.replace(/\/+$/, '')}/${value}`
}
