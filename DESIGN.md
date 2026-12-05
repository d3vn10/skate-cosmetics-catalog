# Design guide

How to keep the site looking and behaving like skate.'s menus. Read this before changing UI.

## Spirit
- The look follows the in-game customization menus: dark charcoal, bold uppercase headings, blue for "selected", grey icon tiles, purple-to-pink item cards.
- **Nothing is perfectly straight.** Skate's UI shows that skaters enjoy imperfect spots: one sidewalk slab has the crack you ollie over. Add a few small tilts and an occasional wobble so the page doesn't feel static. Keep it subtle and readable. Don't use sloppiness as an excuse.
- Recreate the style with our own CSS. Never copy game logos, art or font files.

## Tokens (`css/theme.css`)
All colors, fonts, sizes and motion timing are CSS variables. `site.css` only reads them.

| Token | Use |
|---|---|
| `--bg`, `--bg-glow`, `--noise` | Charcoal background with a soft spotlight and film grain |
| `--panel`, `--tile`, `--tile-hover` | Dark panels; grey icon tiles |
| `--accent` (#0a8bff) | Selected tab, selected panel, focus. Selected things turn blue with black text |
| `--card-top/mid/bottom` | Item card gradient (purple to pink) |
| `--pass-free` / `--pass-premium` | Scout badge silver (free track) / gold (premium) |
| `--event`, `--exclusive`, `--district` | Other acquisition markers |
| `--tilt-a/b/c` | The few fixed tilts (about 1deg) |
| `--wobble-min/max` | ms between idle wobbles (`js/wobble.js`) |
| `--card-min`, `--card-min-mobile` | Grid card width (keep cards small: 112px desktop, 78px phone) |

## Type (Google Fonts)
| Font | Variable | Where |
|---|---|---|
| Permanent Marker | `--font-marker` | Page titles (`.script-title`), brand, rip card name |
| Montserrat 800 | `--font-heading` | Panel and section headings, uppercase |
| Bebas Neue | `--font-label` | Nav, buttons, group tabs, key caps, field labels |
| Anton | `--font-number` | Counts, season numbers, district levels |
| Montserrat 600 | `--font-body` | Everything else |

## Components
- **Key caps** (`.key`): white square with a black letter, like Q / E / Esc in the game. Show one only where the key really works.
- **Panels** (`.panel`, `.home-panel`): dark block, uppercase heading. They turn blue when selected or hovered, like the game's highlighted panel.
- **Icon tabs** (`.cat-tab`, `.home-tile`): square grey tiles with a category glyph from `js/icons.js`. The selected one is white with a blue glyph, scaled up, and its label shows below.
- **Item card** (`.card`): gradient tile, glyph or thumbnail, name strip with the rarity gem on the left, acquisition markers bottom-left, and a green ✓ corner when owned (★ for wishlist).
- **Rarity** (`.rarity-badge`): tinted pill with a diamond, like "◆ Collector". **District** shows as its icon with the unlock level on top (`markIcons.district`). These two stand on their own; they are not tags.
- **Acquisition markers** (`markHTML`):
  - Season pass: scout badge, silver (free) or gold (premium), holding the season's final reward art or the season number.
  - Event: ticket (earned) or price tag (sold bundle).
  - Exclusive or limited: star (platform bundles, fundraisers, packs).
- **Rip card** (`.rip-card`): the profile, like the game's customizable player card. Avatar square, background banner, name in marker, title below in small caps. Sizes: `small` (top bar, menu) and `large` (editor).

## Layout
- **Home** (`#/`): like the Skaters menu without the character. Group panels with tiles on the left (Apparel, Accessories, Board), big-icon panels on the right (Skater, Profile, Other), a finder in the middle (search, quick finds), and a season number row at the bottom.
- **Browse** (`#/browse?...`): filters on the left, group pills, icon tab row with Q/E, a toolbar, chips, and an infinite-scroll grid. All state lives in the URL.
- **Item** (`#/item/<id>`): stage on the left (3D viewer when the item has a model, with 3D / Image / Auto-rotate / Reset view buttons and a one-line controls hint under it; otherwise the image); detail panel with the category tile top right, brand, rarity + district, name, how to get it, owned/wishlist, facts, then related items.
- **Collection** (`#/profiles`): rip card editor, progress, owned and wishlist.

## Imperfection rules
- Fixed tilts go on a few elements only: the page title, one panel per column, the selected group tab, every 11th/17th card, the category badge, the large rip card.
- `js/wobble.js` wobbles one random visible element every 2.5 to 6 s (`WOBBLE_TARGETS`). Add new elements there instead of animating everything.
- Always respect `prefers-reduced-motion` (it turns all of this off).

## Data hooks (manifest)
- `items[].rewards`: `[{type:"pass",season,tier}, {type:"event",name,how:"earned"|"sold"}, {type:"exclusive",name,kind:"platform"|"fundraiser"|"pack"}]`. Without it, markers come from tags (`pass-free`, `pass-premium`, `season-N`) and pack sources.
- `items[].district`: `{id, level}`; `districts[]`: `{id, name, icon}`.
- `seasons[]`: `{id, name, finalReward}`. `finalReward` is an item id whose art fills the scout badge.
- `data/item-flags.json`: per-item notes (e.g. special effects). Each flag shows as a fact row on the item page (suspected ones with a muted "(unverified)") and as a yes/no filter panel.
- `items[].model` / `items[].gameModel` + `game.modelBase`: the item's 3D model (see README "3D models").
- `items[].addedIn`: the patch or build the item was added in. Defaults to the earliest of `gameBuilds`. Items are never removed, so this is the only build shown.
- Filters are `FACETS` in `js/catalog.js`; groups are `GROUPS`.

## Section isolation

Apparel, Skateboard, Build kit and Profile are separate catalogs. On a section page nothing from another section appears:

- Grid items, filter and facet values, counts, sub-type rows and the Q/E row come only from that section.
- The section switcher is the top nav. The group row (with per-section counts) shows only on the All page.
- The top-right count is the section's own total on section pages. Home and the collection show the overall total. The All page shows none.
- Brand filters sit in a row under the category row, on section pages only. Brands come from data/brands.json: an item gets a brand when one of the brand's tokens is a whole word of its game file name (or its id is in `itemBrands`). A brand logo is optional; the name is the fallback. Hidden when no item in the section has a brand.
- Old section links (group=deck) redirect to Skateboard.
- Search from a section page stays in that section. Search from home or the collection is global.
- "More from <set>" on an item page stays in the item's section. "More <category>" already does.

Cross-section views are allowed only where they belong: home (quick finds, section tiles), the collection and rewards overviews, and bundle or pack pages whose items span sections. Any new view must state which kind it is.

## Locked baseline (as of PR #16, 2026-12-05)

This is the approved look. Any UI change must match it and the screenshots in `docs/design-baseline/` unless Devan asks otherwise. Values below are read from `css/theme.css` and `css/site.css`; if you change one on purpose, update this section and the screenshots in the same PR.

Screenshots (1440x900 desktop, 390x844 mobile): `home-desktop`, `apparel-desktop`, `skateboard-desktop`, `build-kit-desktop`, `profile-section-desktop`, `item-desktop`, `collection-desktop`, `home-mobile`, `browse-mobile`, `item-mobile`. Retake with Playwright against `python3 -m http.server 8080`.

### Exact tokens
| Token | Value |
|---|---|
| `--bg` / `--bg-glow` | #1b1d22 / #3a3d46 (radial glow at 72% 18%, 1200x700, fixed) |
| `--panel` / `--panel-2` | #131417 / #1d1f24 |
| `--tile` / `--tile-hover` / `--border` | #2a2c31 / #3a3d44 / #2c2e35 |
| `--text` / `--muted` | #f1f1f1 / #9a9ca5 |
| `--accent` / `--accent-ink` | #0a8bff / #050505 |
| `--card-top/mid/bottom` | #6a4bd0 / #a77bef / #f08bd0 (180deg, mid stop at 70%) |
| `--owned` / `--wish` / `--danger` | #2ec55f / #ffb02e / #ff5a5a |
| `--pass-free` / `--pass-premium` | #c9ced6 / #f2c230 |
| `--event` / `--exclusive` / `--district` | #49d0ff / #ff6bb5 / #9cff57 |
| `--radius` / `--gap` | 2px / 14px |
| `--card-min` / `--card-min-mobile` | 112px / 78px |
| `--tilt-a/b/c` | -1.2deg / .8deg / -.5deg |
| `--wobble-min/max` | 2500 / 6000 ms |
| Grain | `--noise` fractal noise, body overlay at opacity .06; panels use it with `soft-light` blend |

### Type scale
- Body: Montserrat 600, 14px / 1.4. Headings: Montserrat 800, uppercase, line-height 1.05.
- Page title (`.script-title`): Permanent Marker, `clamp(34px, 5vw, 58px)`, uppercase, tilt `--tilt-a`, shadow `3px 3px 0 rgba(0,0,0,.45)`.
- Brand 24px marker (18px on phone). Nav: Bebas Neue 21px (17px phone), letter-spacing .03em. Group tabs: Bebas 20px.
- Counts (`.n`): Anton 13px. Toolbar count: Anton 20px. Season numbers: Anton 18px. Home panel heading 26px, filter panel heading 17px.
- Card name 11.5px (9.5px phone), two-line clamp.

### Layout and spacing
- Top bar: sticky, 8px 24px padding, gap 18px, 3px `--accent` bottom border, dark gradient (#0c0c0e). Active nav item is a blue block with black text.
- Home: 3 columns `minmax(250px,330px) 1fr minmax(250px,330px)`, gap 22px, margin-top 18px. Home tiles 44px, gap 7px. One panel per side column is tilted (`--tilt-c`, `--tilt-b`). Panels turn blue on hover/focus.
- Browse: `250px` filters + grid, gap 20px; filters sticky at top 66px. Grid gap 8px (6px phone), grid box padding 12px (8px phone).
- Footer: `.view` grows (`flex: 1 0 auto`, full width) so the footer always sits at the bottom of the viewport; footer has 40px top margin and a 1px top border; the unofficial-fan-site disclaimer stays.

### Category tabs
- Tabs are 46px squares, gap 26px between wrapped rows and 6px between tabs, so the selected tab's label (shown under it) never touches the next row. Selected tab: #f2f2f2 with accent glyph, scale 1.1, shadow. Q and E key caps sit at the row ends.
- Group tabs (All page only): the selected one is blue and tilted `--tilt-c`.

### Hover and motion
- Card hover/focus: rotate returns to 0deg, lifts 3px, 3px accent outline; transition 120ms on transform and rotate.
- Card tilts: every 11th (+4) at -.8deg, every 17th (+9) at .6deg. List and details views have no tilt.
- Wobble: `js/wobble.js`, one random element every 2.5-6 s, .7s ease-out. `prefers-reduced-motion` disables all transitions and animation.
- Focus ring: 3px white, 2px offset.

### Brand logos and UI icons
- Both come from the game textures and live in the private bucket, not in the repo: brand logos at `/img/brands/<texture>.webp` (`logo` in data/brands.json), UI icons at `/img/ui/<texture>.webp` (data/ui-icons.json, keyed `currency.*`, `rarity.*`, `platform.*`, `event.*`, `pass.*`, `ui.*`).
- Every image is optional. A missing logo shows the brand name as text; a missing icon shows nothing (the owned corner shows its ✓). Nothing may break without the bucket, so the baseline screenshots are taken without images and show text chips.
- Medium brand chips: logo 40px tall, at most 120px wide, `object-fit: contain`, on `--tile`; `tile: "light"` puts a dark logo on #dfe2e8. The name stays in the DOM for screen readers and shows only when there is no logo. On the item page the brand is a link (same logo, 34px tall) to that brand within the item's section.
- Icons: rarity badge 22px (replaces the diamond when the game icon exists), currency 18px before the price, event/platform marks 20px (34px on the item page), owned corner check 15px.
- Do not put brand logos or game icons in screenshots in the repo.

### Season panel (home)
- A dark panel (`--panel` with grain) centered under the grid: width fit-content, padding 12px 18px, margin-top 34px, gap 8px. Season tiles are 36px Anton numbers on #f2f2f2. The last (current) season is blue with black text and tilted `--tilt-b`.

### Breakpoints
| Max width | Change |
|---|---|
| 1100px | Home grid becomes 2 columns; the finder spans the top row |
| 960px | Browse is one column; filters become a full-screen drawer (Filters button); item page, two-col and card editor stack |
| 700px | Top bar wraps; search collapses to an icon toggle; rip card full width; group tabs fill the row; category tabs become a grid (min 52px, 50px tall); cards use `--card-min-mobile`; home is one column; `.view` padding 14px 12px 48px |
