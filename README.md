# *skate.* Cosmetics Catalog

A fan-made catalog of cosmetics for the game *skate.*

**Live site: https://skate-cosmetics-catalog.d3vn.workers.dev/**

## What it does

- Browse apparel, skateboard and build kit cosmetics, each in its own section
- Filter by category, brand, rarity, source and more
- Item pages with a 3D model viewer (orbit, pan, zoom, auto-rotate)
- Local profiles that track owned and wishlist items (stored in your browser)
- Shows the game build each item was added in

## Run it locally

- Static site, no build step
- Serve the repo root over HTTP (`file://` does not work):

```bash
python3 -m http.server 8080
# open http://localhost:8080
```

- Tests: `python3 -I -m unittest discover -s tools/tests`

## Hosting

- Cloudflare Workers, deployed from `main` (`wrangler.jsonc`)
- `worker/index.js` serves `/img/*` and `/3d/*` from a private R2 bucket; everything else is static
- Images and models are not stored in the repo

## More docs

- [DESIGN.md](DESIGN.md): UI rules and locked baseline
- Sections below: data fields, game data import, images, 3D models

## Disclaimer

Unofficial fan site. Not affiliated with or endorsed by Electronic Arts or Full Circle. *skate.* and all related names, logos and trademarks belong to their respective owners.

## Folder layout

```
index.html          page shell
css/site.css        styles
js/app.js           UI: routing, browse grid, filters, item modal, profiles page
js/catalog.js       loads the manifest, filter + sort logic
js/store.js         profile storage (localStorage)
data/cosmetics.json the catalog manifest: the only file you edit to add items
models/             optional local .glb files for the 3D viewer (game models live in R2)
assets/thumbs/      regular and large thumbnails
tools/              build_cosmetics.py regenerates data/cosmetics.json
```

## Adding or updating items

Everything comes from `data/cosmetics.json`. No code changes are needed.

```json
{
  "id": "hat_fedora",
  "name": "Fedora",
  "category": "hats",
  "rarity": "common",
  "price": 500,
  "currency": "Gold",
  "source": "Shop",
  "added": "2026-01-10",
  "tags": ["formal", "classic"],
  "description": "Optional text shown on the item page.",
  "thumbnail": "assets/thumbs/hat_fedora.png",
  "thumbnailLarge": "assets/thumbs/hat_fedora_large.png",
  "model": "models/hat_fedora.glb"
}
```

| Field | Required | Notes |
| --- | --- | --- |
| `id` | yes | Unique and stable. Profiles store owned and wishlist items by this id, so do not change it. |
| `name` | yes | Shown on cards and in search. |
| `category` | yes | Must match a `categories[].id`. |
| `rarity` | yes | Must match a `rarities[].id`. Its order in the list sets rarity sorting. |
| `price` | no | Number, or omit / `null` if the item has no price. |
| `currency`, `source`, `added`, `description` | no | Shown on the item page. `added` drives "Newest first". |
| `tags` | no | Free text. Tag filters require every selected tag to match. |
| `thumbnail` | no | Grid image. If missing or broken, a generated placeholder is shown. |
| `thumbnailLarge` | no | Image shown in the item page. Falls back to `thumbnail`. |
| `model` | no | Path or URL to a `.glb` file. Enables the 3D viewer. |
| `gameModel` | no | Model key (set by `tools/apply_models.py`); loads `<game.modelBase>/<key>.<game.modelExt>`. |
| `sourceUrl` | no | http(s) link to where the item's details come from. Shown as "Reference" on the item page. |

Add categories or rarities in their arrays at the top of the file. Each rarity can set a `color`.

## 3D models

Item pages show a 3D viewer ([`<model-viewer>`](https://modelviewer.dev/), glTF 2.0) when the item has a model: drag to orbit, right-drag or two fingers to pan, scroll or pinch to zoom, plus Auto-rotate and Reset view. Items without a model, or whose model fails to load, show their image. The viewer script loads only when a model is shown. The "3D model" filter appears once some items in a section have one.

- `model` on an item: a path or URL to a `.glb` (for hand-made or local files in `models/`).
- `gameModel` on an item (set by `tools/apply_models.py`): the site loads `<game.modelBase>/<gameModel>.<game.modelExt>` (default ext `glb`). With `modelBase` `"3d"` the Worker serves `/3d/<key>.glb` from the bucket's `models/` prefix.

Game models are not stored in the repo. Pipeline (like the images):

1. Export: reskate-backporter's `cosmetic-export` writes a GLB per item. Save each as `RAW/<gamePath>.glb` so its path is the item's key. Today it exports one item per run and leaves textures as separate PNGs (no material in the GLB), so models show untextured until the exporter embeds them.
2. Optimize: `python3 -I tools/prepare_models.py RAW WEB --names-from data/cosmetics.json` (Node.js; runs `gltf-transform optimize`). Defaults: meshopt geometry, WebP textures, longest texture side 1024, no simplification. Options: `--compress draco|quantize|none`, `--texture-compress avif|ktx2|none`, `--texture-size N`, `--size REGEX=N` per path, `--simplify-ratio 0.5`, `--extra=<any optimize flag>`. Reruns skip finished files. A 700 KB test model became 114 KB.
3. Upload: `python3 -I tools/upload_images.py WEB --bucket skate-cosmetics-images --prefix models/ --wrangler`.
4. Link: `python3 -I tools/apply_models.py WEB --model-base 3d` sets `gameModel` on every item whose `gamePath` equals a model's key (exact, case-insensitive; `--key id` to match ids). It also accepts a text file of keys. Re-run it after `import_game_catalog.py`.

Keep scale and orientation consistent across exports (Y up, metres) so the viewer needs no per-item tuning.

## Item flags (special effects and other notes)

`data/item-flags.json` attaches notes to items by exact item id or exact game path. Each flag type under `types` becomes a fact row on the item page and a yes/no filter. `status`: `confirmed` (checked in game), `suspected` (found in game data, shown as "(unverified)"), `none` (checked, does not apply; hidden). `note` is the text shown.

Special effects (fire, glitch, glowing eyes) are not rendered by the 3D viewer, so they are listed here instead. Merge what the exporter detects with:

```bash
python3 -I tools/apply_flags.py special-effects.json --manifest data/cosmetics.json
```

New finds come in as `suspected`; anything already set to `confirmed` or `none` is left alone, so verify an item by changing its status by hand.

## Profiles

- Each profile keeps its own owned and wishlist lists. Switch profiles from the top bar.
- Profiles are stored in this browser's localStorage. Use **Profiles → Export** to back up
  a profile to a JSON file, and **Import** to load it on another device.
- Items can be marked owned or wishlisted from the item page or the Profiles page.

## Where the code is going

The UI only talks to `ProfileStore` (`js/store.js`) and `loadCatalog` (`js/catalog.js`).
Moving profiles to a server means replacing the store while keeping its method names.

## Real skate. data

`data/cosmetics.json` is generated by `tools/build_cosmetics.py` from EA's official season posts and store listings.
Add or edit rows in that script, then run `python3 tools/build_cosmetics.py data/cosmetics.json`.
EA does not publish per-item rarity or SVB prices, so those items use the `unconfirmed` rarity and no price.

## Game-data items (from the game files)

`tools/import_game_catalog.py` merges the item lists that reskate-backporter's `catalog-export` writes (one `catalog.json` per game build) into the manifest, next to the curated items.

```bash
python3 -I tools/import_game_catalog.py --manifest data/cosmetics.json --out data/cosmetics.json \
  --catalog 60929=PATH/catalog.json --catalog 61013=PATH/catalog.json --report import_report.txt
```

- Categories come from `tools/game_category_map.json` (game folder to site category). Edit it to remap or add categories.
- Unknown stays unknown: rarity is `unconfirmed`, price is empty. Names the game stores in plain text are used; others are derived from the file path and flagged `nameSource: "path"`.
- Each item keeps `gamePath`, `gameItemType`, `gameBuilds` and the game's thumbnail texture names (`gameThumb`, `gameThumbLarge`). No images are exported or published yet.
- `--links links.json` (`{"curated id": "game path"}`) attaches game data to a curated item instead of adding a duplicate. Matching is by exact game path only.
- `--overrides overrides.json` (`{"game path": {"name": "...", "rarity": "epic", "price": 500}}`) is where results from in-game inspection go. Re-running the import keeps them.
- Re-running is safe: earlier imported items (`origin: "game-data"`) are replaced.
- Newer builds whose item documents don't parse yet: export them with backporter `catalog-export --keep-unparsed /own_` (path only, `item_type: "unparsed"`), and pass the build's texture list (`texture-export --thumbnails --list` → `textures.tsv`) with `--textures`. Such items get a category from their folder, a name from the path, and a thumbnail only when `thumbnails.byName` (`thumbnail/tool/{file}`, `{file}_lrg`) names a listed texture exactly (`gameThumbSource: "file-name"`). An older build's parsed copy of the same path always wins over an unparsed one.
- The browse grid shows 120 items at a time with a "Show more" button.
- Tests: `python3 -I -m unittest discover -s tools/tests`.

### District boxes

`data/district_boxes.json` lists each district's boxes (name, price, pool size, pool items). One box unlocks per district level: a box's level is its `level`, or the district's `firstLevel` plus its place in the list. `tools/apply_boxes.py` writes `districts[]` and `boxes[]` into the manifest and tags every pool item with `district: {id, level, box}`, which the site shows as the district icon with the level on it.

```bash
python3 -I tools/apply_boxes.py                                   # after every import
python3 -I tools/apply_boxes.py --pools found.json --write-boxes  # merge pools found in game data
```

Pool entries can be game paths, site ids or game file names. Run it again after `import_game_catalog.py`, because the import rebuilds game items.

## Theme

See [DESIGN.md](DESIGN.md) for the UI rules (fonts, components, the imperfection rules, data hooks).

All colors, fonts and card gradients live in `css/theme.css` as CSS variables. Filters are declared in `FACETS` (`js/catalog.js`) and category groups in `GROUPS`; adding a manifest field only needs a new facet entry. Browse state is in the URL (`#/browse?cat=tops&rarity=epic&sort=newest`).

## Contact sheets

`tools/contact_sheet.py` lays thumbnails out as labelled pages, every tile the same size, chosen as large as fits: `--images PNG_DIR --out sheet.png [--manifest data/cosmetics.json] [--build 61201] [--category tops] [--thumb large|small] [--label file|name|thumb] [--max-size 1920x1080] [--min-tile N] [--label-lines 3]`. `--min-tile` splits into `sheet_1.png`, `sheet_2.png`, ... instead of shrinking tiles below N px.

## Game images (private R2 bucket)

Game thumbnails are not stored in this repo. They live in a private Cloudflare R2 bucket (`skate-cosmetics-images`) and the site Worker (`worker/index.js`) serves them at `/img/<texture name>.webp`.

1. Export: `texture-export` in reskate-backporter writes PNGs by exact texture name (`--names data/cosmetics.json --prefix thumbnail/ --max-dim 768`).
2. Optimize: `python3 -I tools/prepare_images.py PNGS WEBPS --names-from data/cosmetics.json --quality 75 --size '_lrg$=768' --max-dim 256` (Pillow). Lossy WebP with metadata stripped, no alpha channel when an image is opaque, only textures the site references, and a longest side per name pattern (`--size REGEX=N`, first match wins; cards use the 256 px texture, the item page the `_lrg` one). `--format avif` and `--trim` (crop transparent borders) are optional; set `game.imageExt` to match the format. It prints total size before and after, and re-running skips files already done with the same settings.
3. Upload: after `npx wrangler login`, `python3 -I tools/upload_images.py WEBPS --bucket skate-cosmetics-images --wrangler` (no API token needed). Alternatively use an R2 API token with `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` in the environment and omit `--wrangler` (boto3; skips objects already there).
4. Turn images on: `--image-base img` on the importer, or set `game.imageBase` to `"img"` in `data/cosmetics.json`. Items then use `<imageBase>/<gameThumb>.webp`; a missing image falls back to the category glyph.

The Worker binds the bucket, so the bucket must exist before this config is deployed.

### Brand logos and UI icons

Same bucket and Worker. The pages ask for them by exact texture name from two configs (`logo` per brand in `data/brands.json`, `icons` in `data/ui-icons.json`), so the staging tool copies exactly those:

1. Stage: `python3 -I tools/stage_assets.py STAGED --ui UI_PNG_DIR --brands BRAND_PNG_DIR` (the game's UI and brand textures; lists missing names and fails on them unless `--allow-missing`).
2. Optimize: `python3 -I tools/prepare_images.py STAGED WEBPS --quality 80 --size '^brands/=320' --max-dim 256`
3. Upload: `python3 -I tools/upload_images.py WEBPS --bucket skate-cosmetics-images --wrangler`

Keys come out as `ui/<texture>.webp` and `brands/<texture>.webp`, which the Worker serves at `/img/ui/...` and `/img/brands/...`. A missing image never breaks a page: logos fall back to the brand name, icons to nothing. To add a brand, add it to `data/brands.json` (`tokens` are whole words of the item's game file name; `logo` is optional) and stage again. To add an icon, add a key to `data/ui-icons.json`. Brand textures that are not brands (graphic themes, other games) stay out.
