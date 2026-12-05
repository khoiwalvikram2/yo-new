import { Armchair, Cherry, Club, Dices, Disc3, FerrisWheel, Flame, Gamepad2, Gem, Rocket, Star, Video, type LucideIcon } from 'lucide-react'
import { categoryIconSrc, glyphKey, type GlyphKey } from './lobbyModel'

const ICONS: Record<GlyphKey, LucideIcon> = {
  roulette: Disc3,
  show: FerrisWheel,
  crash: Rocket,
  jackpot: Gem,
  slots: Cherry,
  cards: Club,
  featured: Star,
  top: Flame,
  table: Dices,
  lounge: Armchair,
  live: Video,
  game: Gamepad2,
}

/** A category's icon: the admin's upload when there is one, else a line glyph picked from the name. */
export default function CategoryGlyph({ name, iconData }: { name: string; iconData: string | null }) {
  if (iconData) return <img src={categoryIconSrc(iconData)} alt="" loading="lazy" onError={(event) => { event.currentTarget.style.display = 'none' }} />
  const Icon = ICONS[glyphKey(name)]
  return <Icon aria-hidden="true" />
}
