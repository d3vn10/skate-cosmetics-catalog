#!/usr/bin/env python3
"""Copy the game textures the site references (UI icons, brand logos) into one folder, ready to optimize and upload.

  python3 -I tools/stage_assets.py OUT --ui UI_PNG_DIR --brands BRAND_PNG_DIR [--dry-run] [--allow-missing]

Names come from the site's own config, so the list never drifts from what the pages ask for:
  data/ui-icons.json  every value under "icons"      -> OUT/ui/<texture>.png
  data/brands.json    every brand "logo" texture     -> OUT/brands/<texture>.png
Sources are exact file names (<texture>.png, no fuzzy matching). Missing textures are listed and make the run fail
unless --allow-missing is given. The OUT layout matches the bucket keys (/img/ui/..., /img/brands/...), so the rest
of the pipeline is the one in the README "Game images" section:

  python3 -I tools/prepare_images.py OUT WEBPS --quality 80 --size '^brands/=320' --max-dim 256
  python3 -I tools/upload_images.py WEBPS --bucket skate-cosmetics-images --wrangler

Add another asset set by adding a (config file, name extractor, folder) entry to SETS below.
"""
import argparse, json, shutil, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _is_name(v):
    """A bare texture name (not a path or URL)."""
    return isinstance(v, str) and v and not any(c in v for c in '/:\\')


def ui_names(cfg):
    return sorted({v for v in (cfg.get('icons') or {}).values() if _is_name(v)})


def brand_names(cfg):
    return sorted({b['logo'] for b in (cfg.get('brands') or []) if _is_name(b.get('logo'))})


# arg name, folder inside OUT, config file, name extractor
SETS = [
    ('ui', 'ui', 'data/ui-icons.json', ui_names),
    ('brands', 'brands', 'data/brands.json', brand_names),
]


def plan(names, src_dir, out_dir):
    """[(name, source path or None, destination)] for every texture name."""
    src_dir, out_dir = Path(src_dir), Path(out_dir)
    out = []
    for n in names:
        src = src_dir / f'{n}.png'
        out.append((n, src if src.is_file() else None, out_dir / f'{n}.png'))
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('out')
    for arg, *_ in SETS:
        ap.add_argument(f'--{arg}', metavar='DIR', help=f'folder with the {arg} PNGs (skipped when not given)')
    ap.add_argument('--root', default=str(ROOT), help='repo root holding the data/ configs (default: this repo)')
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--allow-missing', action='store_true')
    a = ap.parse_args(argv)

    missing = found = 0
    for arg, folder, config, extract in SETS:
        src = getattr(a, arg)
        if not src:
            continue
        cfg = json.loads((Path(a.root) / config).read_text(encoding='utf-8'))
        rows = plan(extract(cfg), src, Path(a.out) / folder)
        for name, s, dest in rows:
            if s is None:
                missing += 1
                print(f'missing  {folder}/{name}.png', file=sys.stderr)
            else:
                found += 1
                if not a.dry_run:
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(s, dest)
        print(f'{folder}: {sum(1 for r in rows if r[1])} of {len(rows)} textures found')
    print(f'{"would copy" if a.dry_run else "copied"} {found} files, {missing} missing')
    return 1 if missing and not a.allow_missing else 0


if __name__ == '__main__':
    sys.exit(main())
