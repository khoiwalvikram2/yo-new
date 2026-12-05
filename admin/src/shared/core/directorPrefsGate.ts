/**
 * A Super Admin's requests carry the director mode and whitelabel saved for them in the database. On a page load
 * the UI store starts at core mode and learns the saved choice a moment later (uiStore loads it); a request sent
 * before that read All whitelabels: Withdrawals said "0 pending" until its 15-second poll, Players "0 players"
 * until the next navigation. The auth link (api.ts) waits here before it reads the store, at most
 * DIRECTOR_PREFS_WAIT_MS, so a slow or failed answer never holds the app.
 *
 * No imports: api.ts and uiStore.ts both use this, and they already import each other.
 */
export const DIRECTOR_PREFS_WAIT_MS = 4000

let settled = false
let timedOut = false
let release: () => void = () => {}
let known: Promise<void> = new Promise((resolve) => { release = resolve })

/** Whether the database's answer has been applied. */
export function directorPrefsSettled(): boolean {
  return settled
}

/** Resolves once the saved mode is known, or after `waitMs` (then every later request goes at once). */
export function waitForDirectorPrefs(waitMs: number = DIRECTOR_PREFS_WAIT_MS): Promise<void> {
  if (settled || timedOut) return Promise.resolve()
  return new Promise((resolve) => {
    const timer = setTimeout(() => { timedOut = true; resolve() }, waitMs)
    void known.then(() => { clearTimeout(timer); resolve() })
  })
}

/**
 * Marks the saved mode known and lets waiting requests go. Returns whether requests may already have gone with
 * other values (the wait ran out, or an earlier answer was applied), so a caller whose values changed asks the
 * queries again.
 */
export function settleDirectorPrefs(): boolean {
  const wentAhead = settled || timedOut
  settled = true
  release()
  return wentAhead
}

/** Closes the wait again: on sign-out, so the next sign-in waits for its own saved mode. */
export function resetDirectorPrefsGate(): void {
  settled = false
  timedOut = false
  known = new Promise((resolve) => { release = resolve })
}
