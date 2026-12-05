#!/usr/bin/env python3
"""Optimize exported PNG textures (reskate-backporter `texture-export`) for the web, keeping the folder layout.

  python3 -I tools/prepare_images.py PNG_DIR OUT_DIR [options]

  --format webp|avif     output format (default webp; the site's game.imageExt must match)
  --quality 75           lossy quality, 0-100
  --alpha-quality 80     quality of the transparency channel (WebP)
  --max-dim N            longest side for files no --size rule matches (0 = keep)
  --size REGEX=N         longest side for files whose path matches REGEX (repeatable, first match wins),
                         e.g. --size '_lrg$=768' --size '.*=256'
  --trim                 crop fully transparent borders (changes framing; off by default)
  --names-from FILE      only convert textures the manifest references (gameThumb / gameThumbLarge)
  --names-key KEY        manifest item key to read with --names-from (repeatable; default both above)
  --effort N             encoder effort: WebP method 0-6 / AVIF speed is 10-N (default 6)

Metadata (EXIF, ICC, XMP) is dropped, and images with no transparency are saved without an alpha channel.
Images are never enlarged. Files already converted with the same settings and newer than their source are
skipped, so a run can be resumed; changing a setting converts everything again. Needs Pillow (11.3+ for AVIF).
"""
import argparse, json, re, sys
from pathlib import Path

STAMP = '.prepare_images.json'


def parse_sizes(rules):
    out = []
    for r in rules:
        pat, _, n = r.rpartition('=')
        if not pat or not n.isdigit():
            raise SystemExit(f'--size expects REGEX=N, got {r!r}')
        out.append((re.compile(pat), int(n)))
    return out


def target_dim(rel, sizes, default):
    for pat, n in sizes:
        if pat.search(rel):
            return n
    return default


def optimize(im, max_dim, trim):
    from PIL import Image
    im = im.convert('RGBA')
    alpha = im.getchannel('A')
    if trim:
        box = alpha.getbbox()
        if box and box != (0, 0, *im.size):
            im = im.crop(box)
            alpha = im.getchannel('A')
    if max_dim and max(im.size) > max_dim:
        im.thumbnail((max_dim, max_dim), Image.LANCZOS)
        alpha = im.getchannel('A')
    if alpha.getextrema()[0] == 255:  # fully opaque: no alpha channel needed
        im = im.convert('RGB')
    im.info = {}
    return im


def convert(src, dst, opts, max_dim):
    from PIL import Image
    with Image.open(src) as im:
        im = optimize(im, max_dim, opts.trim)
    dst.parent.mkdir(parents=True, exist_ok=True)
    if opts.format == 'avif':
        im.save(dst, 'AVIF', quality=opts.quality, speed=max(0, 10 - opts.effort))
    else:
        im.save(dst, 'WEBP', quality=opts.quality, alpha_quality=opts.alpha_quality,
                method=min(6, opts.effort), exact=False)


def manifest_names(path, keys):
    data = json.loads(Path(path).read_text(encoding='utf-8'))
    return {it[k] for it in data.get('items', []) for k in keys if it.get(k)}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('png_dir')
    ap.add_argument('out_dir')
    ap.add_argument('--format', choices=['webp', 'avif'], default='webp')
    ap.add_argument('--quality', type=int, default=75)
    ap.add_argument('--alpha-quality', type=int, default=80)
    ap.add_argument('--max-dim', type=int, default=0)
    ap.add_argument('--size', action='append', default=[])
    ap.add_argument('--trim', action='store_true')
    ap.add_argument('--names-from')
    ap.add_argument('--names-key', action='append', default=[])
    ap.add_argument('--effort', type=int, default=6)
    a = ap.parse_args(argv)
    sizes = parse_sizes(a.size)
    src_root, out_root = Path(a.png_dir), Path(a.out_dir)
    wanted = manifest_names(a.names_from, a.names_key or ['gameThumb', 'gameThumbLarge']) if a.names_from else None

    settings = {k: getattr(a, k) for k in ('format', 'quality', 'alpha_quality', 'max_dim', 'size', 'trim', 'effort')}
    stamp = out_root / STAMP
    same = stamp.exists() and json.loads(stamp.read_text()) == settings
    out_root.mkdir(parents=True, exist_ok=True)
    stamp.write_text(json.dumps(settings))

    done = skipped = failed = unused = 0
    before = after = 0
    for src in sorted(src_root.rglob('*.png')):
        rel = src.relative_to(src_root).with_suffix('').as_posix()
        if wanted is not None and rel not in wanted:
            unused += 1
            continue
        dst = out_root / f'{rel}.{a.format}'
        before += src.stat().st_size
        if same and dst.exists() and dst.stat().st_mtime >= src.stat().st_mtime:
            skipped += 1
            after += dst.stat().st_size
            continue
        try:
            convert(src, dst, a, target_dim(rel, sizes, a.max_dim))
            done += 1
            after += dst.stat().st_size
        except Exception as e:  # keep going; report at the end
            failed += 1
            print(f'failed {src}: {e}', file=sys.stderr)
    if wanted is not None:
        missing = len(wanted) - done - skipped - failed
        print(f'{unused} PNGs not referenced by the manifest were skipped; {missing} referenced textures have no PNG')
    pct = f' ({100 * after / before:.1f}% of the PNGs)' if before else ''
    print(f'converted {done}, kept {skipped}, failed {failed}; '
          f'{before / 1e6:.1f} MB PNG -> {after / 1e6:.1f} MB {a.format}{pct} in {out_root}')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
