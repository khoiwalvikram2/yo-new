export type CasinoCategoryType = 'GENERAL' | 'TOP' | 'FEATURED' | 'LOUNGE' | 'CRASH'
export type CasinoCategoryDbType = 'general' | 'top' | 'featured' | 'lounge' | 'crash'

export function toCasinoCategoryDbType(type: CasinoCategoryType | null | undefined): CasinoCategoryDbType {
  if (type === 'TOP') return 'top'
  if (type === 'FEATURED') return 'featured'
  if (type === 'LOUNGE') return 'lounge'
  if (type === 'CRASH') return 'crash'
  return 'general'
}

export function toCasinoCategoryType(type: unknown): CasinoCategoryType {
  if (type === 'top') return 'TOP'
  if (type === 'featured') return 'FEATURED'
  if (type === 'lounge') return 'LOUNGE'
  if (type === 'crash') return 'CRASH'
  return 'GENERAL'
}
