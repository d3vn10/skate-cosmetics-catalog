#!/usr/bin/env python3
"""Lay item thumbnails out as a labelled contact sheet (one or more pages), every tile the same size.

  python3 -I tools/contact_sheet.py --images PNG_DIR --out sheet.png [selection] [layout]

Selection (from the manifest; default: every game item with the chosen thumbnail):
  --manifest data/cosmetics.json
  --build 61201            only items whose first game build is this (repeatable)
  --category tops          only these categories (repeatable)
  --thumb large|small      which thumbnail field: gameThumbLarge (default) or gameThumb
  --label file|name|thumb  tile label: the item's file name (default), its site name, or the texture's file name
Layout:
  --max-size 1920x1080     page size limit; the grid is chosen so all tiles fit and are as large as possible
  --min-tile 0             if tiles would be smaller than this, split into pages instead (out_1.png, out_2.png, ...)
  --font-size 0            label size in px (0 = scaled to the tile)
  --label-lines 3          lines per label (long names break at '_'; overflow is cut in the middle)
  --bg '#111111' --fg '#eeeeee'

Images are looked up as <PNG_DIR>/<texture name>.png (texture-export's layout), or .webp. Items whose image is
missing are listed on stderr and left out. Needs Pillow.
"""
import argparse, json, math, sys
from pathlib import Path


def select(manifest, builds, categories, field):
    out = []
    for it in manifest.get('items', []):
        if not it.get(field):
            continue
        if builds and (it.get('gameBuilds') or [None])[0] not in builds:
            continue
        if categories and it.get('category') not in categories:
            continue
        out.append(it)
    return out


def label_for(it, kind, field):
    if kind == 'name':
        return it.get('name', '')
    src = it.get('gamePath', '') if kind == 'file' else it.get(field, '')
    return src.replace('\\', '/').rsplit('/', 1)[-1]


def best_grid(n, w, h, label_frac=0.22, gap=4):
    """(cols, rows, tile) maximizing the square tile side for n tiles with a label strip under each."""
    best = (1, n, 0)
    for cols in range(1, n + 1):
        rows = math.ceil(n / cols)
        side = min((w - gap * (cols + 1)) / cols, (h - gap * (rows + 1)) / rows / (1 + label_frac))
        if side > best[2]:
            best = (cols, rows, int(side))
    return best


def load_font(size):
    from PIL import ImageFont
    for name in ('DejaVuSans.ttf', 'arial.ttf', 'Arial.ttf', 'segoeui.ttf'):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    return ImageFont.load_default()


def wrap(draw, text, font, width, lines=2):
    """Break at '_' (file names) to fit width in at most `lines` lines; the last line is cut with '…'."""
    parts, out, cur = text.replace('_', '_​').split('​'), [], ''
    for p in parts:
        if draw.textlength(cur + p, font=font) <= width or not cur:
            cur += p
        else:
            out.append(cur)
            cur = p
    out.append(cur)
    if len(out) > lines:
        out = out[:lines - 1] + [''.join(out[lines - 1:])]
    # Too long for the last line: cut the middle so the distinguishing end (variant number) stays.
    last = out[-1]
    while draw.textlength(last, font=font) > width and len(last) > 3:
        mid = len(last) // 2
        last = last[:mid - 1] + '…' + last[mid + 1:].lstrip('…')
    out[-1] = last
    return out


def render(tiles, w, h, font_size, bg, fg, lines=3, gap=4):
    label_frac = 0.11 * lines + 0.02
    from PIL import Image, ImageDraw
    cols, rows, side = best_grid(len(tiles), w, h, label_frac, gap)
    label_h = int(side * label_frac)
    page_w = cols * side + gap * (cols + 1)
    page_h = rows * (side + label_h) + gap * (rows + 1)
    sheet = Image.new('RGB', (page_w, page_h), bg)
    draw = ImageDraw.Draw(sheet)
    font = load_font(font_size or max(7, label_h // lines - 2))
    for k, (path, label) in enumerate(tiles):
        r, c = divmod(k, cols)
        x, y = gap + c * (side + gap), gap + r * (side + label_h + gap)
        with Image.open(path) as im:
            im = im.convert('RGBA')
            im.thumbnail((side, side), Image.LANCZOS)
            sheet.paste(im, (x + (side - im.width) // 2, y + (side - im.height) // 2), im)
        ty = y + side
        for line in wrap(draw, label, font, side, lines):
            draw.text((x + side / 2, ty), line, fill=fg, font=font, anchor='ma')
            ty += font.size + 1
    return sheet, side


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--images', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--manifest', default='data/cosmetics.json')
    ap.add_argument('--build', action='append', default=[])
    ap.add_argument('--category', action='append', default=[])
    ap.add_argument('--thumb', choices=['large', 'small'], default='large')
    ap.add_argument('--label', choices=['file', 'name', 'thumb'], default='file')
    ap.add_argument('--max-size', default='1920x1080')
    ap.add_argument('--min-tile', type=int, default=0)
    ap.add_argument('--font-size', type=int, default=0)
    ap.add_argument('--label-lines', type=int, default=3)
    ap.add_argument('--bg', default='#111111')
    ap.add_argument('--fg', default='#eeeeee')
    a = ap.parse_args(argv)
    w, h = (int(v) for v in a.max_size.lower().split('x'))
    field = 'gameThumbLarge' if a.thumb == 'large' else 'gameThumb'
    items = select(json.loads(Path(a.manifest).read_text(encoding='utf-8')), set(a.build), set(a.category), field)
    tiles, missing = [], []
    for it in sorted(items, key=lambda i: label_for(i, a.label, field)):
        base = Path(a.images) / it[field]
        path = next((p for p in (base.with_name(base.name + '.png'), base.with_name(base.name + '.webp')) if p.exists()), None)
        (tiles.append((path, label_for(it, a.label, field))) if path else missing.append(it[field]))
    for m in missing:
        print(f'missing image: {m}', file=sys.stderr)
    if not tiles:
        sys.exit('no images to lay out')
    pages = 1
    frac = 0.11 * a.label_lines + 0.02
    while a.min_tile and best_grid(math.ceil(len(tiles) / pages), w, h, frac)[2] < a.min_tile and pages < len(tiles):
        pages += 1
    per = math.ceil(len(tiles) / pages)
    out = Path(a.out)
    for p in range(pages):
        sheet, side = render(tiles[p * per:(p + 1) * per], w, h, a.font_size, a.bg, a.fg, a.label_lines)
        dst = out if pages == 1 else out.with_name(f'{out.stem}_{p + 1}{out.suffix}')
        sheet.save(dst)
        print(f'{dst}: {min(per, len(tiles) - p * per)} tiles of {side}px, {sheet.width}x{sheet.height}')
    print(f'{len(tiles)} items, {len(missing)} without an image, {pages} page(s)')


if __name__ == '__main__':
    main()
