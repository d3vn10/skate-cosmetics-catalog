#!/usr/bin/env python3
"""Convert exported PNG textures (reskate-backporter `texture-export`) to WebP for the site, keeping the folder layout.

  python3 -I tools/prepare_images.py PNG_DIR OUT_DIR [--quality 80] [--max-dim 768] [--lossless-below 0]

Needs Pillow. Files already converted and newer than their source are skipped, so a run can be resumed.
"""
import argparse, sys
from pathlib import Path


def convert(src, dst, quality, max_dim):
    from PIL import Image
    with Image.open(src) as im:
        im = im.convert('RGBA')
        if max_dim and max(im.size) > max_dim:
            im.thumbnail((max_dim, max_dim), Image.LANCZOS)
        dst.parent.mkdir(parents=True, exist_ok=True)
        im.save(dst, 'WEBP', quality=quality, method=6)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('png_dir')
    ap.add_argument('out_dir')
    ap.add_argument('--quality', type=int, default=80)
    ap.add_argument('--max-dim', type=int, default=0, help='shrink so the longer side is at most this (0 = keep)')
    a = ap.parse_args(argv)
    src_root, out_root = Path(a.png_dir), Path(a.out_dir)
    done = skipped = failed = total_bytes = 0
    for src in sorted(src_root.rglob('*.png')):
        dst = out_root / src.relative_to(src_root).with_suffix('.webp')
        if dst.exists() and dst.stat().st_mtime >= src.stat().st_mtime:
            skipped += 1
            total_bytes += dst.stat().st_size
            continue
        try:
            convert(src, dst, a.quality, a.max_dim)
            done += 1
            total_bytes += dst.stat().st_size
        except Exception as e:  # keep going; report at the end
            failed += 1
            print(f'failed {src}: {e}', file=sys.stderr)
    print(f'converted {done}, skipped {skipped}, failed {failed}; {total_bytes / 1e6:.1f} MB in {out_root}')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
