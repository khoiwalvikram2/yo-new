// The eight stake buttons of the phone row slip (owner 2026-12-16). A tap sets the stake to the button's amount; the
// player can change the amounts ("Edit stake"), kept on this device.
export const STAKE_CHIPS_KEY = 'stakex_stake_chips'
export const DEFAULT_STAKE_CHIPS = [100, 500, 1000, 2000, 5000, 10000, 25000, 50000]
const MAX_CHIP = 99999999

export function validStakeChip(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= MAX_CHIP
}

export function loadStakeChips(): number[] {
  try {
    const saved = JSON.parse(localStorage.getItem(STAKE_CHIPS_KEY) ?? 'null')
    if (Array.isArray(saved) && saved.length === DEFAULT_STAKE_CHIPS.length && saved.every(validStakeChip)) return saved
  } catch { /* blocked or broken storage: the defaults */ }
  return [...DEFAULT_STAKE_CHIPS]
}

export function saveStakeChips(chips: number[]): void {
  try { localStorage.setItem(STAKE_CHIPS_KEY, JSON.stringify(chips)) } catch { /* kept for this visit only */ }
}
