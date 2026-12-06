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
- [docs/REFERENCE.md](docs/REFERENCE.md): data fields, game data import, images, 3D models

## Disclaimer

Unofficial fan site. Not affiliated with or endorsed by Electronic Arts or Full Circle. *skate.* and all related names, logos and trademarks belong to their respective owners.
