# Skate cosmetics catalog

Static fan site (no build step) for browsing *skate.* cosmetics, with filters, a 3D viewer and local profiles (owned/wishlist). Live: https://skate-cosmetics-catalog.d3vn.workers.dev/ (never use any other workers.dev subdomain).

## Commands
```bash
python3 -m http.server 8080                    # serve the repo root; file:// does not work
python3 -I -m unittest discover -s tools/tests # tests (Python 3, stdlib; Pillow/boto3 only for image tools)
python3 -I tools/import_game_catalog.py --help # merge reskate-backporter catalog-export JSON into data/cosmetics.json
python3 -I tools/apply_boxes.py                # re-run after every import (import rebuilds game items)
```
Image pipeline (export, convert, upload to R2, turn on): see docs/REFERENCE.md "Game images". 3D models: docs/REFERENCE.md "3D models" (`tools/prepare_models.py`, `tools/apply_models.py`, Worker `/3d/`).

## Deploy
- Cloudflare Workers from `main` (`wrangler.jsonc`); GitHub Actions/Pages is not used.
- `worker/index.js` serves `/img/*` (images) and `/3d/*` (models, bucket prefix `models/`) from the private R2 bucket, everything else from static assets.
- Images are not stored in the repo.

## Layout
- `index.html`, `css/theme.css` (tokens) + `css/site.css`, `js/{app,catalog,store,icons,wobble}.js`
- `data/cosmetics.json` is generated; edit `data/*.json` sources and `tools/` scripts, not the output by hand for imported items.
- UI rules: read [DESIGN.md](DESIGN.md) before UI work. Field reference and data tools: [docs/REFERENCE.md](docs/REFERENCE.md) (the former README).

## Rules
- Any UI change must match DESIGN.md ("Locked baseline") and the screenshots in `docs/design-baseline/`, unless Devan asks otherwise. If a change is intended, update both in the same PR.
- Keep all paths relative (site may be served under a subpath).
- Section isolation: Apparel, Skateboard, Build kit and Profile are separate catalogs. A section page never shows another section's items, filters or counts. Cross-section only on bundle/pack pages and pass/event reward overviews.
- Item `id` is stable; profiles store ids. Never rename.
- Unknown stays unknown: rarity `unconfirmed`, empty price. Only exact game path matches link data to items.
- Data sources are game builds 60929 and 61013 plus public EA posts. No pre-early-access (NDA) history.
- Show only the build an item was added in.
- Keep the unofficial-fan-site / trademarks disclaimer in the footer.
- Public repo: no personal details, local paths, tokens or credentials in files or commits.
- New filters: add a `FACETS` entry in `js/catalog.js`; new category groups go in `GROUPS`.
