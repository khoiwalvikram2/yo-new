# user02 — Cinema Night

The owner chose this look on 2026-12-17: "D · Cinema Night — Apple TV style, black, full-bleed hero, pink wala kr do".
The mockup is board D on the canvas https://claude.ai/artifact/345FqoeTwmK6Mw5Q17k69B, with a Mac and an iPhone screen.
Cinema Night replaces the Trader Desk (DESIGN-TRADER.md). A backup of the Trader Desk is in tmp/user02-trader-backup-2026-12-17/.

## Decisions the owner made

- **Opens dark ("Dono, kaale se shuru").** Light stays as the second mode.
  - The default mode in theme.ts is `DEFAULT_THEME_MODE = 'dark'`.
  - `THEME_MODE_VERSION` is '5', so picks saved under the light Trader Desk are dropped.
  - index.html paints dark before any script runs.
  - The admin's Default Theme (App Configuration → Branding & Theme) still wins over the built-in default, and a visitor's own pick wins over both.
- **Game cards: the earlier label, without the gold ("golden border ko chodekr baki ... waise hi kr do phle wala").** The card is a rounded dark tile with no border. Under the art the provider pill (green dot, a faint white edge) straddles the art's bottom edge, and the game name sits centred in the dark strip below it. A soft shadow rises from the very bottom of the card, under the game name, up into the art (owner 2026-12-28: "bottom se shadow and fade ... jha provider name and game name hai usk niche se"), tinted with the site's action colour `--mb-red` (pink today, the sign-in button's colour), so an admin colour change recolours it too. The home page's Live Casino and Slots rows (GameStrip, cinema.css) draw the same shadow on their tiles. On hover the art dims and a white "Play Now" capsule appears. This is `src/styles/casino-card-label.css`, the last stylesheet in main.tsx. It replaced the plain D tile ("D wala card") the owner had first picked.
- **Nothing is borrowed from user01's look.** That means no graphite bar and no dark gold.
- **The admin's Theme Colors apply (owner 2026-12-28: "edhar se jo theme select krte hai vhi theme user02 me apply hone chahiye").** This replaces the 2026-12-17 rule "pink always". The preset or key colours saved in App Configuration, Branding & Theme are written by `applyPlayerTheme` as one `mb-player-theme` style block, as in user01: action, link, chrome and both modes' page, panel, text and line. Matchbook Red, the default, writes nothing, so a site with no theme saved keeps the Cinema Night pink and black. The few pink tokens the shared theme does not derive (`--mb-live`, `--mb-bar-muted`, link hover, focus border and ring) lean on themed tokens, so they follow too. The white capsule buttons (`--cin-cta`) are Cinema Night's own and stay neutral. The Default Theme (light/dark) and the sports icon set also come from the admin.
- **The banner stays where it was ("jha banner section tha vha banner section hi rhega").** The home opens with the adverts (PromotionFolio), as before. The game hero that was briefly built above them was removed.

## Colours

The key colours below are a valid shared player theme; tests/theme-literals.test.cjs checks this.

| | Light | Dark |
|---|---|---|
| Page | #F5F5F7 | #000000 |
| Panel | #FFFFFF | #1C1C1E |
| Text | #1D1D1F | #F5F5F7 |
| Line | #D2D2D7 | #38383A |

- **Chrome:** #000000 in both modes. It covers the header, the phone tab bar and the footer.
- **Action (pink):** #FF375F, with dark ink (#141518) on it, never white. It is used for the LIVE tags, the active tab, focus rings and the wordmark tile.
- **Links:** #D70040 in light mode and #FF6482 in dark mode.
- **Primary buttons are a neutral capsule, not the pink:**
  - Deposit and Register (they sit on black): white with black text in both modes (`--cin-cta`).
  - The lobby's Load more, its selected provider pill and Try again (they sit on the page): near-black with white text on light pages, white with black text on dark ones (`--cin-page-cta`).
- **Admin themes:** they apply (see above). The brand and chrome shades in matchbook-tokens.css are playerThemeTokens' own output for these key colours, so a theme re-derives the whole set consistently.

## Type

- **Text:** SF Pro, where the device has it, or Inter.
- **Figures:** SF Mono or JetBrains Mono, with tabular figures.
- **Weights:** titles are 700.

## Layers

- **matchbook-tokens.css:** every `--mb-*` token.
- **trader.css:** still loaded. It keeps the layout rules the tests pin: header heights, the no-sports grid (which /casino and /slots now use too) and the guest phone band.
- **cinema.css:** loaded last (main.tsx). It repaints the following:
  - **Header:** black glass with a blur. It is solid black on light pages, where translucent black would look grey.
  - **Nav:** the current page sits in a frosted pill.
  - **Search:** a glass capsule, folded to a round button when space is short.
  - **Buttons:** Withdraw and Login are glass capsules; the avatar and the icon buttons are round.
  - **Phone tab bar:** black glass with the active tab in pink.
  - **Home rows:** they sit on the page with no panel, under the banner. Their headings are 22px bold.
  - **No Popular strip (owner 2026-12-28, "home page se ye wala section remove kr do"):** nothing sits between the banner and the rows: no In-play, Sports or Live Casino chips. The header nav row and the phone tab bar carry those pages.
  - **Crash Zone on the light page (owner 2026-12-28):** with no panel it loses its night sky, so on the light page its heading, See All, arrows and See-all tile take the page's ink, the pill a dark amber, and the stars go. The round and the game tiles keep their own dark. The dark theme keeps the zone as it was.
  - **Home row heads:** See All is a capsule button with a pink chevron. The arrows are round buttons; phones hide them, because rows are swiped. The LIVE badge stays whole at every width.
  - **Home Live Casino and Slots rows (owner 2026-12-17: "es section ko bhi thoda profectional redesing kro"):**
    - The tiles wear the casino card's label: a dark rounded tile (210px, 168px on phones), the provider pill with a green dot on the art's bottom edge, and the name centred under it.
    - One white play button over the art on hover replaces the small round play buttons.
    - Hover lifts the tile 3px with a soft shadow.
    - The drifting row fades at both edges instead of chopping a tile.
  - **Home Casino lounge (owner 2026-12-17: "es wale section ko bho profectional bnao"):**
    - The admin's mosaic layout stays, from casino-lounge.css.
    - Tiles are 14px, with no hairline under the head and a soft 3px lift and art zoom on hover.
    - The provider is a glass pill with a green dot, set over a bold title.
    - The feature tile carries a white Play capsule.
    - The other tiles show one white round button in the centre on hover, in place of the dark corner squares.
    - Phones have no hover, so tiles keep a small glass corner button, and it stays put after a tap. The numbered chips are glass pills.
  - **Lobby, "D · Tabs + Grid" (owner 2026-12-28: "esko maine approve kiya"):** /casino and /slots are one component, `CasinoLobby` (`kind` "live" or "slots"), with no left column. Design doc: docs/superpowers/specs/2026-12-28-user02-casino-slots-tabs-grid-design.md.
    - Not full screen (owner 2026-12-28: "left and right side se gap hone chahye", then "thoda jada gap ... dono side se"): the lobby is a centred column 1280px wide, so wide screens get an equal gap on both sides (about 320px each at 1920px); six grid columns still fit.
    - The title row: the h1 ("Casino" / "Slots") and a 300px search. Phones have no title row (owner 2026-12-28; the h1 stays for screen readers): the search is a pill field in the provider line, after the "All providers ▾" button (the whole line on Recently played and Liked).
    - Sticky text line tabs: All, the admin's categories with games, then Recently played and Liked for a signed-in player. The current tab is ink over a 2px pink line. The tab is `?cat=`.
    - One line of provider pills that scrolls sideways ("All providers" first; a selected pill is the page capsule). Phones get one "All providers ▾" button that opens the provider drawer. Hidden on Recent and Liked.
    - **All lists each category as its own section, as before D** (owner 2026-12-28: "jaise phle category waise game show hote the waise hi show hone"): the category name, See All (opens that category's tab) and round arrows, over two lines of tiles that scroll sideways together (one page, 24 games; fewer than six stay on one line). The tiles take the grid's column width, so a desktop window shows six (five, four, three) whole columns; phones show two whole tiles a line (owner 2026-12-28: "ek line me mobile me 2 game hi"), swipe, and have no arrows; the tab grid is two columns on phones too. Sections appear from the top as categories answer, so a late one never pushes a row down; with no category the All tab is the grid.
    - A category tab (and search, Recent, Liked) is one grid, `repeat(auto-fill, minmax(196px, 1fr))` (six columns at 1440px and 1280px; three on phones), then a white Load more capsule: 24 games a page. No sort: the backend ignores it.
    - No hero, no lounge band and no rail. The tiles' label is casino-card-label.css, loaded after cinema.css.

## Not built

- The mockup's full-bleed game hero. The owner kept the banner section in its place instead.
