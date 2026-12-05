import { useEffect, useState, type CSSProperties } from 'react'
import { LoaderCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CasinoCardItem } from '@/types'
import { getCasinoGames } from '@/lib/api/user'
import { useLaunchGame } from './useLaunchGame'

/** Cards read for the band: three show on desktop, phones swipe through all of them. */
export const FEATURE_LIMIT = 6

type Kind = 'live' | 'slots'
type Props = { kind: Kind; providers?: string[] }

function toItem(g: any): CasinoCardItem | null {
  const gameIdRaw = g?.gameId ?? g?.game_id ?? g?.id ?? g?.externalId
  const gameId = gameIdRaw != null ? String(gameIdRaw) : ''
  if (!gameId) return null
  return {
    title: String(g?.title || g?.name || g?.gameName || '').trim(),
    provider: String(g?.provider_name || g?.provider || g?.vendorName || '').trim(),
    imageUrl: g?.imageUrl || g?.thumbnail || g?.thumbnailUrl || g?.image || '',
    gameId,
    category: g?.category || g?.mainCategory || '',
  }
}

/** A large card: the art on its own blurred backdrop (provider art is 3:2, so nothing is cropped), the name and
 *  provider, and one button. The button's hit area stretches over the card, so the art opens the game too. */
function FeatureCard({ item, live }: { item: CasinoCardItem; live: boolean }) {
  const { t } = useTranslation()
  const { launch, loading, error } = useLaunchGame(item.gameId)
  const title = item.title?.trim() || t('nova.genericGame')
  const provider = item.provider?.trim() || t('nova.genericProvider')
  const art = item.imageUrl ? ({ '--lounge-art': `url(${JSON.stringify(item.imageUrl)})` } as CSSProperties) : undefined
  // eslint-disable-next-line no-restricted-syntax -- a CSS variable carrying the card's own art for its backdrop
  return <article className="nova-lounge-card" style={art}>
    <div className="nova-lounge-card-art" aria-hidden="true">
      {item.imageUrl && <img src={item.imageUrl} alt="" loading="lazy" decoding="async" onError={(event) => { event.currentTarget.style.display = 'none' }} />}
      {live && <span className="nova-lounge-live">{t('casinoLobby.liveBadge', { defaultValue: 'Live' })}</span>}
    </div>
    <div className="nova-lounge-card-copy">
      <strong>{title}</strong>
      <span>{provider}</span>
    </div>
    <button type="button" className="nova-lobby-btn is-primary nova-lounge-card-cta" onClick={() => void launch()} disabled={loading} aria-label={`${live ? t('casinoLobby.joinTable', { defaultValue: 'Join table' }) : t('casinoLobby.playNow', { defaultValue: 'Play Now' })}: ${title}`}>
      {loading && <LoaderCircle className="nova-lobby-spin" aria-hidden="true" />}
      {live ? t('casinoLobby.joinTable', { defaultValue: 'Join table' }) : t('casinoLobby.playNow', { defaultValue: 'Play Now' })}
    </button>
    {error && <p className="nova-lounge-card-error" role="alert">{error}</p>}
  </article>
}

/** The Featured Lounge's top band (owner 2026-12-05, mockup C): live tables up front on /casino, popular slots on
 *  /slots. It follows the provider filter, holds its height while it loads, and is left out when there is nothing. */
export default function LoungeFeature({ kind, providers }: Props) {
  const { t } = useTranslation()
  const live = kind === 'live'
  const scope = JSON.stringify([kind, [...(providers ?? [])].sort()])
  const [loaded, setLoaded] = useState<{ scope: string; items: CasinoCardItem[] } | null>(null)

  useEffect(() => {
    let cancelled = false
    const base = live ? { liveOnly: true } : { slots: true }
    getCasinoGames({ ...base, page: 1, limit: FEATURE_LIMIT, providers: providers && providers.length > 0 ? providers : undefined })
      .then((res: any) => {
        if (cancelled) return
        const items = (Array.isArray(res?.data) ? res.data : []).map(toItem).filter(Boolean) as CasinoCardItem[]
        setLoaded({ scope, items: items.slice(0, FEATURE_LIMIT) })
      })
      .catch(() => { if (!cancelled) setLoaded({ scope, items: [] }) })
    return () => { cancelled = true }
  // scope carries kind and the provider values.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope])

  const loading = !loaded || loaded.scope !== scope
  if (!loading && loaded.items.length === 0) return null
  const title = live ? t('casinoLobby.liveTables', { defaultValue: 'Live tables' }) : t('casinoLobby.popularSlots', { defaultValue: 'Popular slots' })

  return <section className="nova-lounge-feature" aria-labelledby="nova-lounge-feature-title" aria-busy={loading || undefined}>
    <header className="nova-lounge-feature-head">
      {live && <span className="nova-lounge-live" aria-hidden="true">{t('casinoLobby.liveBadge', { defaultValue: 'Live' })}</span>}
      <h2 id="nova-lounge-feature-title">{title}</h2>
    </header>
    <div className="nova-lounge-feature-track">
      {loading
        ? Array.from({ length: 3 }, (_, index) => <span key={index} className="nova-lounge-card is-skeleton" aria-hidden="true" />)
        : loaded.items.map((item, index) => <FeatureCard key={`${item.gameId}-${index}`} item={item} live={live} />)}
    </div>
  </section>
}
