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
- **Sports off** (owner 2026-12-05, asiaclub): there is no sports rail, so the page has the same space on the left and
  the right at 801px and up.
  - `MainLayout` leaves `Sidebar` out and marks the shell `.nova-shell-nosports`, whose workspace takes the whole row
    (trader.css). The language picker is on the Settings page, as on phones.
  - On the home, the side column holds only the featured casino rails. It takes no room until one of them shows
    games (`.is-nosports` in nova-exchange-home.css), so an empty or missing featured category leaves no empty column.
  - The lobbies keep their 88px category rail.
- **Sports and Matka off** (owner 2026-12-05): nothing in the panel speaks of exposure, open bets, teams or markets.
  - Exposure and My Bets exist only while sports or matka is on (`hasOpenBetProducts`, `src/lib/openBets.ts`). The
    header drops Exposure and Available, and the wallet sheet drops its exposure row. My Bets leaves the footer,
    the account menu, the phone menu and the rail, and its route needs sports or matka (`RequireFeature` takes a list).
  - My Bets and Statements show a tab only for a product that is on; a link to a hidden tab lands on the first one.
  - With sports off the search is "Search games" (header, dialog title, hint, placeholder and empty states), and the
    home FAQ leaves out the three exchange questions (Back/Lay, MO/BM/F, locks). With matka off too, the last
    answer drops the exposure wording (`homeFaq.a5NoExposure`).
  - Phones get no menu button (☰): the header is marked `.is-no-menu` and the logo keeps 12px from the edge. The
    tab bar, the account sheet and the header's light/dark button cover what the menu held.
  - The news ticker and the footer description are the admin's own text: change them in admin.

**Card bars.** Section heads (`.nova-ex-nameplate`) are the navy desk bar in both modes. The casino lobbies are the
exception: see Featured Lounge below.

**Bet slip, always open** (`src/components/sport-event/BetSlipDock.tsx`):
- **1280px and up** (`useSlipDock`): the slip is docked at the top of the event page's side column for a signed-in
  player.
  - It is empty until a price is picked. Clicking outside does not close it.
  - It empties again with the clear button, Cancel, or a placed bet.
- **801–1279px:** the slip is the rail drawer (`BetSlipDrawer`).
- **Phones:** the slip is the bottom sheet.
- Only one `DesktopBetSlipSidebar` is ever mounted.

**Phone.** The header and tab bar are navy, and the current tab is cyan.
- Signed out (owner 2026-12-05): one 52px band holds the menu (if any), the logo, search, light/dark, Login and
  Register (`.is-guest` in trader.css; 82px with the news strip). The second band (wallet, Deposit) is for signed-in
  players. Below 361px the light/dark button gives way (it is also in Settings).

**Login and Register sheets.** No logo (owner 2026-12-05): the sheet opens on its heading. `AuthBrand` and the
`.nova-auth-badge` styles are gone.

## Live Casino and Slots: Featured Lounge

The owner picked **C · Featured Lounge** on 2026-12-05 ("live tables up front, mixed card shapes"). The mockup is at
https://claude.ai/artifact/1ZYz1CgRfKd7mxmQdQqMdg#artboard-DirC, with the phone version beside it. A copy of the earlier
lobby files is in `tmp/user02-lobby-backup-2026-12-05/`.

**Rail.** On /casino and /slots, at 801px and up, the shell's left column is a slim category rail instead of the sports
rail.
- The column is 88px wide (`.nova-shell-lobby` in trader.css).
- `MainLayout` renders the empty slot `#nova-lobby-rail`. `CasinoSearch` renders `LobbyRail` into it through a
  portal, so the rail and the phone strip share one set of tabs, one active tab and one provider drawer.
- Each item is an icon over a two-line name. The icon is the admin's upload, or a glyph picked from the name
  (`CategoryGlyph`). The active item is the cyan-tinted step with a cyan edge. Providers is the last item.
- Phones (800px and down) keep the category strip (`LobbyTabs`). The rail column is hidden there.

**Top band** (`LoungeFeature`). /casino shows "Live tables" (live_casino games only, never the Casino tab). /slots
shows "Popular slots".
- Six games are read. Three show on desktop; phones swipe through all six.
- Each card is the art on a 16:9 blurred copy of itself, then the name, the provider and one button: "Join table" or
  "Play Now". The button's hit area covers the card.
- The band follows the provider filter. It shows three placeholders while it loads, and is left out when there is
  nothing to show or the read fails.

**Rows.** Rows sit on the page under a plain 20px heading (17px on phones). They are not boxed panels or navy bars.
The card shape follows the category name (`rowShape` in `lobbyModel.ts`):
- **Poster:** Indian card games (Indian, Teen Patti, Andar Bahar, Dragon Tiger, Poker…). A tall framed card with the art
  in a square well, then the name on two lines. One line of cards.
- **Wide:** crash, instant, game shows, jackpot and Megaways rows. The art on the left half, the name and provider
  beside it, and Play Now always showing. One line of cards.
- **Classic:** every other row. The 3:2 tile in two lines, as before.
- Provider art is mostly 300×200, so no shape crops it. Poster and wide cards are framed in the art's own blurred copy.
  The tile passes its art to the stylesheet in `--lobby-art`.
- See All opens a grid in the same shape.

## Home: Crash Zone

The owner asked on 2026-12-05 for gw's Crash Games section, with the same look, UX and behaviour. It is a port of gw's
`CrashArena` (grandwinn-user), rewritten for this panel: `CrashZone.tsx`, `crash-zone.css` and
`casino/useCrashGames.ts`.

**Place.** On the home, after the matches and before the Casino lounge, only when casino is on.

**Games.**
- The admin sets a category's type to **Crash zone** (`CRASH`; enum value `crash`, migration 0023) and adds its games.
- The panel reads `casinoGames(categoryType: CRASH)`, 20 at a time.
- With no such category it reads the category named `crash-games`, as gw does. With neither, the section is left out:
  no skeleton and no error.
- A Crash zone category never appears among the /casino or /slots categories (user-backend `HOME_ONLY_CATEGORY_TYPES`,
  as for the lounge).
- Crash zone games use their normal thumbnails. There is no custom-image upload for this type.

**Look.**
- The panel is a dark night sky in both themes, with twinkling stars. The tenant colour (`--mb-red`) comes in at the
  top right.
- The head has a "Crash zone" pill, then "See all" with the count and the scroll arrows. Under them come the title
  "Crash Games" and the line "Ride the rocket. Cash out before it crashes."
- The layout follows the panel's own width (container `crash-zone`):
  - Under 600px: the graph on top, then two rows of tiles scrolling sideways. Phones show the first 12, then a See all
    tile with "+N more games".
  - From 600px: the mosaic of 20 games. Every fifth game is a big tile with "Top pick". Small tiles show their name on
    hover.
  - From 760px: the graph (300px) sits beside the mosaic.

**The crash round.**
- The rounds crash at 2.47, 1.32, 5.86, 3.14, 11.2, 1.78, 4.05, 2.02 and 7.38x, in a loop.
- The rocket climbs the curve while the multiplier counts up. It turns gold at 2x and pink at 10x. Then it crashes (red,
  a burst, a shake), and the next round starts.
- Each round shows the next of up to 8 games that have a picture: the picture behind the graph and its name in the
  corner. A tap on the graph opens that game.
- The round plays only while it is on screen and the tab is visible. With reduced motion, the graph shows one still
  frame.

**See all.** Opens every game in place, in a grid of 2 to 6 columns. More games load as the list scrolls, and a "More
games" button does the same. "Show less" brings the round back.

## Checks

- `node scripts/run-tests.cjs` (359 tests) and `npx tsc -b --noEmit`, both run from `user02/`.
- Do not run `npm install` in user02.
