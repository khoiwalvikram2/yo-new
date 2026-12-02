/**
 * Round Detail on the admin bets list opens GMAG's game-history page (`gmagRoundDetail`), so only GMAG bets
 * carry a provider code. Every other provider (GAP, QTech) gets null and the list shows no Round Detail button
 * (admin betListModel canOpenRoundDetail). Pure: no database access.
 */

/** GMAG provider code: use casino_vendors.slug (actual provider code). Fallback: vendor name -> code map. */
const GMAG_VENDOR_NAME_TO_CODE: Record<string, string> = {
  pragmatic: 'pt',
  'pragmatic play': 'pt',
  evolution: 'evoplay',
  'evolution gaming': 'evoplay',
  evoplay: 'evoplay',
  ezugi: 'ezugi',
  playtech: 'pt',
  spribe: 'spribe',
}

export function getGmagProviderCodeForVendorName(vendorName: string | null | undefined): string | null {
  if (!vendorName?.trim()) return null
  const key = vendorName.trim().toLowerCase()
  const exact = GMAG_VENDOR_NAME_TO_CODE[key]
  if (exact) return exact
  for (const [name, code] of Object.entries(GMAG_VENDOR_NAME_TO_CODE)) {
    if (key.includes(name) || name.includes(key.split(/\s+/)[0] ?? '')) return code
  }
  return null
}

/** The `providerCode` a casino bet row carries for Round Detail: GMAG bets only, null for everyone else. */
export function casinoRoundDetailProviderCode(
  providerKey: string | null | undefined,
  vendorSlug: string | null | undefined,
  vendorName: string | null | undefined,
): string | null {
  if (providerKey !== 'gmagcasino') return null
  return vendorSlug ?? getGmagProviderCodeForVendorName(vendorName)
}
