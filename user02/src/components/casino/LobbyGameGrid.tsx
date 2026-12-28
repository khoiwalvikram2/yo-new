import { Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CasinoCardItem } from '@/types'
import LobbyTile from './LobbyTile'
import { PAGE_SIZE } from './lobbyGrid'

type Props = {
  items: CasinoCardItem[]
  loading: boolean
  hasMore: boolean
  loadingMore: boolean
  onLoadMore: () => void
  /** The heart, when a list owns it (Recent and Liked); otherwise each card saves its own. */
  onLike?: (item: CasinoCardItem, nextLiked: boolean) => void | Promise<void>
}

/**
 * The lobby's one game grid (owner 2026-12-28): every game is the shared LobbyTile in the classic 3:2 shape, and a
 * white Load more capsule under it asks for the next page. While loading, one page of skeleton tiles holds the height.
 */
export default function LobbyGameGrid({ items, loading, hasMore, loadingMore, onLoadMore, onLike }: Props) {
  const { t } = useTranslation()
  return (
    <>
      <div className="nova-lobby-grid is-d">
        {loading
          ? Array.from({ length: PAGE_SIZE }, (_, index) => <span key={index} className="nova-ex-tile is-skeleton" aria-hidden="true" />)
          : items.map((item, index) => <LobbyTile key={item.gameId ?? `${item.title}-${index}`} item={item} onLike={onLike ? next => onLike(item, next) : undefined} />)}
      </div>
      {!loading && hasMore && (
        <div className="nova-lobby-foot">
          <button type="button" className="nova-lobby-more" disabled={loadingMore} aria-busy={loadingMore || undefined} onClick={onLoadMore}>
            {loadingMore
              ? <><Loader2 className="nova-lobby-spin" aria-hidden="true" /><span>{t('common.loading')}</span></>
              : t('casinoLobby.loadMore', { defaultValue: 'Load more' })}
          </button>
        </div>
      )}
    </>
  )
}
