/**
 * The browser tab's first paint (owner 2026-12-28: "refresh krta hu to NOVA likha huaa ta hai google tab me thode time
 * k liye"). index.html's head script shows the name and icon saved here before any script loads, so a reload keeps the
 * site's own name in the tab instead of a build-time one. Storage is per origin, so every domain keeps its own.
 * index.html reads these two keys by name: keep them equal.
 */
export const FIRST_PAINT_TITLE_KEY = 'stakex_site_title'
export const FIRST_PAINT_FAVICON_KEY = 'stakex_site_favicon'

// A tenant icon can be an inline data URL; a very large one is not worth a storage slot.
const MAX_SAVED_FAVICON_LENGTH = 100_000

/** Saves the tab's name and icon for the next page load; a blank name or no icon of the site's own removes the saved one. */
export function rememberFirstPaintBrand(title: string, faviconHref: string | null): void {
  try {
    const store = window.localStorage
    if (title) store.setItem(FIRST_PAINT_TITLE_KEY, title)
    else store.removeItem(FIRST_PAINT_TITLE_KEY)
    if (faviconHref && faviconHref.length <= MAX_SAVED_FAVICON_LENGTH) store.setItem(FIRST_PAINT_FAVICON_KEY, faviconHref)
    else store.removeItem(FIRST_PAINT_FAVICON_KEY)
  } catch {
    /* Storage can be disabled or full: the next load shows the build's defaults. */
  }
}
