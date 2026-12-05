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
- **Item** (`#/item/<id>`): stage on the left; detail panel with the category tile top right, brand, rarity + district, name, how to get it, owned/wishlist, facts, then related items.
- **Collection** (`#/profiles`): rip card editor, progress, owned and wishlist.

## Imperfection rules
- Fixed tilts go on a few elements only: the page title, one panel per column, the selected group tab, every 11th/17th card, the category badge, the large rip card.
- `js/wobble.js` wobbles one random visible element every 2.5 to 6 s (`WOBBLE_TARGETS`). Add new elements there instead of animating everything.
- Always respect `prefers-reduced-motion` (it turns all of this off).

## Data hooks (manifest)
- `items[].rewards`: `[{type:"pass",season,tier}, {type:"event",name,how:"earned"|"sold"}, {type:"exclusive",name,kind:"platform"|"fundraiser"|"pack"}]`. Without it, markers come from tags (`pass-free`, `pass-premium`, `season-N`) and pack sources.
- `items[].district`: `{id, level}`; `districts[]`: `{id, name, icon}`.
- `seasons[]`: `{id, name, finalReward}`. `finalReward` is an item id whose art fills the scout badge.
- `items[].addedIn`: the patch or build the item was added in. Defaults to the earliest of `gameBuilds`. Items are never removed, so this is the only build shown.
- Filters are `FACETS` in `js/catalog.js`; groups are `GROUPS`.

## Section isolation

Apparel, Skateboard, Build kit and Profile are separate catalogs. On a section page nothing from another section appears:

- Grid items, filter and facet values, counts, sub-type rows and the Q/E row come only from that section.
- The section switcher is the top nav. The group row (with per-section counts) shows only on the All page.
- The top-right count is the section's own total on section pages. Home and the collection show the overall total. The All page shows none.
- Brand filters sit in a row under the category row, on section pages only. Brands come from data/brands.json (exact item ids). A brand logo is optional; the name is the fallback. Hidden when no item in the section has a brand.
- Old section links (group=deck) redirect to Skateboard.
- Search from a section page stays in that section. Search from home or the collection is global.
- "More from <set>" on an item page stays in the item's section. "More <category>" already does.

Cross-section views are allowed only where they belong: home (quick finds, section tiles), the collection and rewards overviews, and bundle or pack pages whose items span sections. Any new view must state which kind it is.
