# user01 — Design A "Exchange Board", in the Apple look

> **user02 note (owner 2026-12-05):** this file came with the copy of user01. In user02 the layout below still holds,
> but the look is the **Trader Desk** (mockup D1): see [DESIGN-TRADER.md](DESIGN-TRADER.md). Where the two disagree
> on colour, type or shape, DESIGN-TRADER.md wins. The Emerald Salon it replaced is backed up in
> `tmp/user02-salon-backup-2026-12-05/`.

> **Current direction (owner 2026-12-02, after A):** "Mac and iPhone ui/ux ki tarah wala design, professional".
> Design A's layout stays (header + nav row, competitions sidebar, exchange tables, back/lay odds); the visual language
> is Apple's. Where this note and the sections below disagree, this note wins:
> - **Palette:** page #F5F5F7, cards #FFFFFF, text #1D1D1F, secondary #6E6E73, separators #E5E5EA, the global bar
>   graphite #161617. Dark: page #000, cards #1C1C1E.
> - **Accent: dark gold** (owner 2026-12-02, replacing Apple blue): action `--mb-red` #B8860B with **dark ink on it**
>   (`--mb-on-red` #141518 — white fails 4.5:1 on gold); gold as text is the deeper `--mb-red-text` / `--mb-link`
>   #8B6508 (dark theme #E3B95A); on the graphite bar #E8BE55. Never write white text on the accent.
> - **Type:** SF Pro on Apple devices, Inter elsewhere (`--font-inter`); `--mb-font-mono` is the same face — figures are
>   tabular via `font-variant-numeric`, not a monospace font. Large titles 28px/700, −0.022em.
> - **Shape:** controls `--ui-radius` 10px; cards `--mb-radius-card` 16px with `--mb-shadow`; sheets
>   `--mb-radius-sheet` 20px; chips, pills and the Deposit button 999px; odds cells 8px. A card sets `--ui-radius` on
>   itself and resets it to 10px for its children (the radius policy reads the inherited variable).
> - **Materials:** the global bar is `--mb-glass-chrome` + `--mb-glass-filter`; the nav row, news strip, sidebar and
>   phone tab bar are `--mb-glass` frosted light glass. Fills `--mb-fill` / `--mb-fill-2` for capsules and segments.
> - **Controls:** iOS segmented controls (fill track, raised white segment) for small filter sets; capsule chips for
>   scrolling sport/league lists; Apple ID style fields (56px, label inside the box) in the auth sheet.
> - Layers: `styles/design-a.css` (site-wide Apple layer at the end), `topbar-controls.css` (Apple layer at the end),
>   `sidebar/matchbook-sidebar.css` (macOS source list at the end), `modals/auth-modal.css` (Apple ID sheet).

The owner picked direction **A** on 2026-12-02 (mockups: https://claude.ai/artifact/LB9ccXAjt3Xzw1RhJdLNt4, the
first row: "A — Exchange Board: light, dense, odds first"). `user01/` is a full copy of `user/` being restyled to it;
`user/` stays the live panel and is never edited for this work.

## The look in one paragraph

Light grey page, white panels with a 1px hairline border and no shadows, a dark ink chrome (header, nav row), green
actions, blue/pink odds. Dense and data-first: tables and lists before artwork, 14px body text, compact rows, small
uppercase section labels. No gradients, glows, sheens, watermarks or decorative patterns. Flat buttons. One accent.

## Tokens (src/styles/matchbook-tokens.css) — always paint with these

| Use | Token | Light value |
| --- | --- | --- |
| Page | `--mb-page` | #F3F4F6 |
| Panel / card | `--mb-panel` | #FFFFFF |
| Table head row, panel bar | `--mb-panel-2` / `--mb-bar` | #F9FAFB |
| Soft fill (empty cell, chip) | `--mb-soft` | #F3F4F6 |
| Hairline / stronger line | `--mb-line` / `--mb-line-2` | #E5E7EB / #D1D5DB |
| Headings / body / muted | `--mb-ink` / `--mb-text` / `--mb-muted` | #111827 / #1F2937 / #4B5563 |
| Action (buttons, active) | `--mb-red` (historic name) | #0B6E4F green |
| Text on action | `--mb-on-red` | #FFFFFF |
| Action as text / links | `--mb-red-text` / `--mb-link` | #0B6E4F |
| Active row tint | `--mb-brand-wash` | #ECF6F2 |
| Chrome (dark bars) | `--mb-chrome`, `--mb-chrome-field`, `--mb-chrome-line-2` | #10161F, #1C2532, #3A475B |
| Text on chrome | `--mb-chrome-text` / `--mb-chrome-muted` | #FFFFFF / #C9D1DC |
| Back / lay odds | `--mb-back` / `--mb-lay` (+ `-2`, `-soft`) | #8EC5FF / #FFD6DE |
| Ink on odds | `--mb-odds-ink` | #0B1220 |
| Empty / suspended odds cell | `--mb-odds-empty` | #F3F4F6 |
| LIVE badge | `--mb-live` / `--mb-on-live` | #B42318 / #FFFFFF |
| Status | `--mb-green`, `--mb-amber`, `--mb-error` (+ `-bg`, `-ink`, `-line`) | |
| Fonts | `--font-inter` (IBM Plex Sans), `--mb-font-mono` (IBM Plex Mono) | |

Every token has a dark-theme value under `html.dark`; check both themes. The `--mb-brand-*` shades exist for old
rules; Design A uses `--mb-red` flat (no `linear-gradient`/`radial-gradient` on buttons, tabs, badges or panels).

## Type

- IBM Plex Sans everywhere (`font-family: var(--font-inter)`), normal width. Weights 400 / 500 / 600 / 700 only —
  never 800/900 (the old condensed design used heavy weights and large sizes; bring them down).
- IBM Plex Mono (`var(--mb-font-mono)`) for odds, money amounts, times, counts, codes; `font-variant-numeric: tabular-nums`.
- Sizes: body 14px; small/meta 12px; table head and section labels 12px (labels may be uppercase, 600,
  letter-spacing .06em, `--mb-muted`); panel heading 16px/600; page title 20–22px/700; big money figures 18–22px/600.

## Shape and spacing

- `--ui-radius` is 6px and is forced on every element by ui-shared/styles/radius.css (`!important`). Round things set
  `--ui-radius` on themselves (avatars `50%`, pills `999px`). Elements marked `data-ui-radius="square"` stay square.
- Panel: `background: var(--mb-panel); border: 1px solid var(--mb-line);` no shadow. Panel head: 12px 16px padding,
  `border-bottom: 1px solid var(--mb-line)`, 16px/600 title, actions on the right as text links (600, `--mb-link`).
- Table head row: `--mb-panel-2` background, 12px `--mb-muted` labels, 8px 16px padding. Rows: 10–12px 16px padding,
  `border-bottom: 1px solid var(--mb-line)` (or a lighter mix), hover `--mb-hover`.
- Gaps: 16px between panels on desktop, 12px on phones; 8–12px inside groups.
- Touch targets ≥ 44px tall on phones (odds cells 44px everywhere).

## Components

- **Primary button**: `--mb-red` background, `--mb-on-red` text, 600, height 40px desktop / 44px phone, radius 6px.
  Hover `--mb-red-hover`. **Secondary**: `--mb-panel` with 1px `--mb-line-2` border, `--mb-ink` text.
  **On chrome**: transparent with 1px `--mb-chrome-line-2`, white text.
- **Tabs**: either pill buttons (active: `--mb-ink` background, `--mb-panel` text; others: 1px `--mb-line-2` border on
  `--mb-panel`), or underline tabs inside a panel (active: 3px `--mb-red` bar under, `--mb-ink` 600 text).
- **Odds cell**: back `--mb-back`, lay `--mb-lay`, `--mb-odds-ink` text, Plex Mono 600 14px, height 44px, radius 4px,
  price on top and the small stake/volume under it in 11px when shown. Back is always left of lay. Empty or suspended:
  `--mb-odds-empty` with an en dash / lock in `--mb-faint`. Header row labels "1 X 2" or "Back / Lay".
- **LIVE badge**: `--mb-live` background, white, 11px 700 uppercase, padding 1px 6px, radius 3px. In-play dot: 8px
  circle `--mb-live`.
- **Inputs**: 40–44px, 1px `--mb-line-2` border, `--mb-field` background, 6px radius, focus border `--mb-focus` with
  a `--mb-focus-ring` ring; labels 12px `--mb-muted` above the field.
- **Status pills** (pending/success/failed): `--mb-*-bg` background with `--mb-*-ink` text, 12px 600, 999px radius.
- **Empty states**: centred 14px `--mb-muted` text in the panel, one secondary/primary button if there is an action.
- **Game tiles** (casino/slots): artwork in a 6px-radius tile, name 13–14px/600 under it, provider 12px `--mb-muted`;
  no glow, no tilt, no gradient overlays beyond a subtle bottom scrim for text on art.

## Working rules

- Edit only files under `user01/`. Never run `npm install`/`npm ci` (it removes a Tailwind fix on this machine).
- Use tokens, not colour literals. `tests/theme-literals.test.cjs` fails on the old brand red / charcoal literals and on
  white text over a brand background (use `--mb-on-red`). A literal that must stay (e.g. a provider's brand colour)
  carries the comment `theme: fixed` on the same line.
- Keep behaviour, routes, data flow, accessible names and test hooks (class names that tests query, `aria-*`, roles).
  This is a visual redesign. If markup must change for the layout, keep the old class on the element too when a test
  or another stylesheet reads it.
- Tests: `node scripts/run-tests.cjs` in `user01/` (≈45s, all must pass). Typecheck: `npx tsc -b --noEmit` in `user01/`.
- Preview: the dev server is http://localhost:5178 (already running; do not start another). Screenshots:
  `MSYS_NO_PATHCONV=1 node <scratchpad>/shoot.cjs <outDir> "/route,/route2" --auth --clock=2026-10-30T06:00:00Z [--dark] [--widths=1440,390] [--full]`
  then read the PNGs. `--auth` mocks a signed-in player in the browser only (pages that need real account data show
  their error/empty state); `--clock` makes the October fixtures in the local DB current.
- The machine is short of memory: run one screenshot command at a time, one or two routes per call, never a build or a
  second dev server.
