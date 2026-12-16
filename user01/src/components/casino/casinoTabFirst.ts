/**
 * Live Casino page order (owner 2026-12-16: "Isi page par casino pehle"): the admin's Casino-tab
 * categories (Indian Games, Table Games, Crash Games...) come first, then the Live ones.
 *
 * A category the plain live-only list names is Live; one that only the list read with
 * includeCasinoTab names is a Casino-tab category. Each group keeps the order it came in. Without
 * the live-only list (its read failed) the given order stands.
 */
export function casinoTabFirst(names: string[], liveOnlyNames: Iterable<string> | null | undefined): string[] {
  if (!liveOnlyNames) return [...names]
  const live = new Set(Array.from(liveOnlyNames, (name) => String(name ?? '').trim()).filter(Boolean))
  const isLive = (name: string) => live.has(String(name ?? '').trim())
  return [...names.filter((name) => !isLive(name)), ...names.filter(isLive)]
}
