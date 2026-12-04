# Cosmetics Catalog

A static site for browsing a game's cosmetics, filtering them, previewing them in 3D,
and tracking owned and wishlist items per profile.

## Run it

Serve the folder over HTTP. Opening `index.html` directly will not load the catalog.

```bash
cd cosmetics-site
python3 -m http.server 8080
# open http://localhost:8080
```

## Folder layout

```
index.html          page shell
css/site.css        styles
js/app.js           UI: routing, browse grid, filters, item modal, profiles page
js/catalog.js       loads the manifest, filter + sort logic
js/store.js         profile storage (localStorage)
data/cosmetics.json the catalog manifest: the only file you edit to add items
models/             optional .glb files for the 3D viewer
assets/thumbs/      regular and large thumbnails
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
| `model` | no | Path to a `.glb` file. Enables the 3D tab. |

Add categories or rarities in their arrays at the top of the file. Each rarity can set a `color`.

## 3D models

- Export each item as a single `.glb` with its textures embedded. The viewer
  ([`<model-viewer>`](https://modelviewer.dev/)) reads glTF 2.0 only.
- Put the file in `models/` and set `model` on the item.
- Model scale and orientation should be consistent across items so the viewer
  does not need per-item tuning.

## Profiles

- Each profile keeps its own owned and wishlist lists. Switch profiles from the top bar.
- Profiles are stored in this browser's localStorage. Use **Profiles → Export** to back up
  a profile to a JSON file, and **Import** to load it on another device.
- Items can be marked owned or wishlisted from the item page or the Profiles page.

## Where the code is going

The UI only talks to `ProfileStore` (`js/store.js`) and `loadCatalog` (`js/catalog.js`).
Moving profiles to a server means replacing the store while keeping its method names.
