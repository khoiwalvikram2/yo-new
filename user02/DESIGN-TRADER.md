# user02 — Trader Desk

The owner picked **D1 · Trader Desk** on 2026-12-05 ("pro exchange, full depth, slip always open"). The mockup is at
https://claude.ai/artifact/YNrcD6HyuQp9eKpJRd2kuZ#artboard-Main, with the phone version beside it.

Trader Desk replaced the Emerald Salon. A copy of the salon version of `src/`, `tests/` and its docs is in
`tmp/user02-salon-backup-2026-12-05/`.

user02 is a full copy of user01, and the exchange tables and back/lay odds from [DESIGN-A.md](DESIGN-A.md) still hold.
Where the two files disagree on colour, type or shape, this file wins.

## Look

**Modes.** Dark is the default (`DEFAULT_THEME_MODE` in `src/lib/theme.ts`, `class="dark"` in `index.html`).
- `THEME_MODE_VERSION` is `'4'`, so a light mode someone picked on the salon (a v3 value) is ignored.
- Light is the "day desk": white panels on a cool grey page, under the same navy chrome.

**Colours.** Every colour is an `--mb-*` token in `src/styles/matchbook-tokens.css`.

| Part | Dark | Light |
| --- | --- | --- |
| Page | #0A0F1A | #EEF2F7 |
| Panel | #101827 | #FFFFFF |
| Hairline | #22304A | #D5DDE8 |
| Text | #E8EEF7 | #0E1726 |

- **Chrome** (header, card bars, tab bar): navy #0D1422 in both modes.
- **Action:** cyan #38D3E8, always with dark ink (#141518). White text on cyan fails contrast.
- **Links:** #5FDDEE in dark, #0A6B7A in light.
- **Odds at night:**
  - back is deep blue #1B4F86, with depth steps #16416B and #12304F
  - lay is wine #6B2943, with depth steps #4F2133 and #3B1A28
  - prices are light (#F2F6FC)
- **Odds by day:** light blue #B9D8F5 and rose #F5CCD7, with dark figures.
- **Exposure** is shown in pink (`--mb-chrome-out`).
- The key colours pass the shared theme's checks. `tests/theme-literals.test.cjs` checks them, so an admin theme
  still re-derives the set on top.

**Type.** IBM Plex Sans for text. IBM Plex Mono for every figure: prices, sizes, counts, balances, clocks and stakes.
Card-bar titles are 12px capitals with 0.1em tracking.

**Shapes.** Cards 8px, controls 6px, odds cells 4px, the avatar round.

## Layout

**Header** (60px, plus a 32px news strip when there is one). From left to right:
- The mark sits over the sports rail: the letter in a cyan-outlined square, the name, and an EXCHANGE tag. A tenant
  logo replaces all three.
- The product links. The current one has a cyan rule on the bottom edge.
- Search.
  - It is a field with its shortcut key.
  - For a signed-in player at 1600px or less it folds to an icon, so every product link fits. Ctrl/Cmd+K still opens
    it.
- The wallet strip: Main wallet, Exposure and Available, each a label over a mono value.
- Deposit (cyan), the theme toggle and the avatar.
- The Bonus icon is hidden because Bonus is one of the links. Withdraw is hidden at 1440px or less; it is still in the
  account drawer.

**Sports rail.** `MainLayout` renders `Sidebar` again: Popular leagues and All sports.
- Labels are small capitals.
- The chosen row is a cyan-tinted step (`--mb-desk-select`).
- The language picker is back at the bottom of the rail; the salon's footer picker is gone.

**Card bars.** Section heads (`.nova-ex-nameplate`) are the navy desk bar in both modes. Lobby heads get the same bar.

**Bet slip, always open** (`src/components/sport-event/BetSlipDock.tsx`):
- **1280px and up** (`useSlipDock`): the slip is docked at the top of the event page's side column for a signed-in
  player.
  - It is empty until a price is picked. Clicking outside does not close it.
  - It empties again with the clear button, Cancel, or a placed bet.
- **801–1279px:** the slip is the rail drawer (`BetSlipDrawer`).
- **Phones:** the slip is the bottom sheet.
- Only one `DesktopBetSlipSidebar` is ever mounted.

**Phone.** The header and tab bar are navy, and the current tab is cyan.

## Checks

- `node scripts/run-tests.cjs` (337 tests) and `npx tsc -b --noEmit`, both run from `user02/`.
- Do not run `npm install` in user02.
