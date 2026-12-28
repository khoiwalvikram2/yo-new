import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getLikedCasinoGames, getRecentCasinoGames, likeCasinoGame, unlikeCasinoGame } from '@/lib/api/user'
import { useAuth } from '@/lib/auth'
import { notify } from '@/lib/notify'
import type { CasinoCardItem } from '@/types'
import { forLobby, mapLobbyGame, type LobbyKind } from './lobbyGrid'

type Lists = { key: string; recent: CasinoCardItem[]; liked: CasinoCardItem[]; ready: boolean }

const LIKED_CHANGED_EVENT = 'stakex:liked-changed'

const mapGames = (data: unknown): CasinoCardItem[] =>
  (Array.isArray(data) ? data : []).map(mapLobbyGame).filter((item): item is CasinoCardItem => item !== null)

const tag = (recent: CasinoCardItem[], liked: CasinoCardItem[]) => {
  const likedIds = new Set(liked.map(item => item.gameId))
  return recent.map(item => ({ ...item, isLiked: likedIds.has(item.gameId) }))
}

/**
 * The signed-in player's Recently played and Liked games for this lobby (slots on Slots, the rest on Casino), for the
 * last two tabs. A guest asks nothing (both reads need a session). A heart saved on the server (CasinoCard's
 * `stakex:liked-changed` with source "server") reloads Liked and re-tags Recent. `ready` is false until both settle.
 * `toggleLike` is the heart on these two tabs: both lists change at once, the server is told, and a failed save puts
 * them back (as the lobby's Recent and Liked rows did before D).
 */
export function useUserGameLists(kind: LobbyKind): {
  recent: CasinoCardItem[]
  liked: CasinoCardItem[]
  ready: boolean
  toggleLike: (item: CasinoCardItem, nextLiked: boolean) => Promise<void>
} {
  const { t } = useTranslation()
  const { isAuthenticated } = useAuth()
  const key = JSON.stringify([isAuthenticated, kind])
  const [state, setState] = useState<Lists>({ key: '', recent: [], liked: [], ready: false })
  const generation = useRef(0)
  const startedKey = useRef<string | null>(null)

  useEffect(() => {
    if (!isAuthenticated || startedKey.current === key) return
    startedKey.current = key
    const gen = ++generation.current
    const current = () => generation.current === gen
    let recentRaw: CasinoCardItem[] = []
    const readLiked = async () => {
      try { return forLobby(mapGames((await getLikedCasinoGames(200))?.data), kind).map(item => ({ ...item, isLiked: true })) } catch { return [] }
    }
    setState({ key, recent: [], liked: [], ready: false })
    void (async () => {
      const [liked, recent] = await Promise.all([
        readLiked(),
        getRecentCasinoGames(20).then(res => forLobby(mapGames(res?.data), kind), () => [] as CasinoCardItem[]),
      ])
      if (!current()) return
      recentRaw = recent
      setState({ key, liked, recent: tag(recent, liked), ready: true })
    })()

    const onLikedChanged = (event: Event) => {
      if ((event as CustomEvent<{ source?: string }>).detail?.source !== 'server') return
      void readLiked().then(liked => {
        if (current()) setState(previous => (previous.key === key ? { ...previous, liked, recent: tag(recentRaw, liked) } : previous))
      })
    }
    window.addEventListener(LIKED_CHANGED_EVENT, onLikedChanged)
    return () => {
      startedKey.current = null
      window.removeEventListener(LIKED_CHANGED_EVENT, onLikedChanged)
    }
  }, [isAuthenticated, key, kind])

  const toggleLike = async (item: CasinoCardItem, nextLiked: boolean) => {
    const gameId = item.gameId
    if (!gameId) return
    const apply = (liked: boolean) => setState(previous => (previous.key !== key ? previous : {
      ...previous,
      recent: previous.recent.map(game => (game.gameId === gameId ? { ...game, isLiked: liked } : game)),
      liked: liked
        ? (previous.liked.some(game => game.gameId === gameId) ? previous.liked : [...previous.liked, { ...item, isLiked: true }])
        : previous.liked.filter(game => game.gameId !== gameId),
    }))
    apply(nextLiked)
    try {
      if (nextLiked) {
        await likeCasinoGame(gameId)
        notify.success(t('nova.addedToBookmarks'))
      } else {
        await unlikeCasinoGame(gameId)
        notify.message(t('nova.removedFromBookmarks'))
      }
      window.dispatchEvent(new CustomEvent(LIKED_CHANGED_EVENT, { detail: { source: 'server' } }))
    } catch {
      apply(!nextLiked)
      notify.error(t('nova.bookmarkUpdateError'))
    }
  }

  if (!isAuthenticated) return { recent: [], liked: [], ready: true, toggleLike }
  if (state.key !== key) return { recent: [], liked: [], ready: false, toggleLike }
  return { recent: state.recent, liked: state.liked, ready: state.ready, toggleLike }
}
