#!/usr/bin/env python3
"""Merge game-data catalogs (from reskate-backporter `catalog-export`) into data/cosmetics.json.

Curated items stay as they are. Imported items come from the game files only: unknown fields stay unknown
(rarity 'unconfirmed', price null) and names derived from paths are flagged with nameSource='path'.
Re-running is safe: earlier imported items (origin='game-data') are dropped first.

  python3 -I tools/import_game_catalog.py --manifest data/cosmetics.json --out data/cosmetics.json \
      --catalog 60929=PATH/catalog.json --catalog 61013=PATH/catalog.json [--report report.txt]

Optional files (all JSON, all generic):
  --map        folder->category rules, thumbnail patterns, name rules (default tools/game_category_map.json)
  --links      {"<curated item id>": "<game item path>"}: attaches game metadata to a curated item, no duplicate
  --overrides  {"<game item path>": {"name": "...", "rarity": "epic", "price": 500, ...}}: results of in-game
               inspection or localization lookups; any item field can be set
"""
import argparse, json, re, sys
from collections import Counter, defaultdict
from pathlib import Path


def slug(s):
    return re.sub(r'[^a-z0-9]+', '_', s.lower()).strip('_')


def pick_rule(path, item_type, cfg):
    best = None
    for r in cfg.get('rules', []):
        if not path.startswith(r['match']):
            continue
        if r.get('itemType') and r['itemType'].lower() not in (item_type or '').lower():
            continue
        if best is None or len(r['match']) > len(best['match']):
            best = r
    return best or cfg.get('default', {'category': 'other'})


def scalar(v):
    if isinstance(v, str):
        return v.strip()
    if isinstance(v, dict) and '$ref' in v:
        return ''
    return ''


def pretty(t):
    t = t.replace('_', ' ').strip()
    return t[0].upper() + t[1:] if t.islower() else t


def path_names(basename, cfg):
    """(short, full): the path with and without the kind words (own_/gen_/numbers always dropped)."""
    strip = set(cfg.get('nameStripTokens', []))
    kinds = tuple(cfg.get('nameKindWords', []))
    toks = [t for t in basename.split('_') if t and not t.isdigit() and t not in strip]
    short = toks[1:] if toks and kinds and toks[0].startswith(kinds) and len(toks) > 1 else toks
    cap = lambda ts: ' '.join(t.capitalize() for t in ts) or basename
    return cap(short), cap(toks)


def derive_name(item, basename, cfg):
    """(name, source, full_path_name). Game-provided text first, then a readable form of the path.
    With nameSkipLowercaseWord a one-word all-lowercase game name ('balloon', 'urban') is treated as a
    generic label and the path-derived name is used instead."""
    short, full = path_names(basename, cfg)
    for f in cfg.get('nameFields', []):
        for k, v in item.get('fields', {}).items():
            if k.lower() == f.lower() and scalar(v):
                t = scalar(v)
                if cfg.get('nameSkipLowercaseWord') and t.islower() and ' ' not in t and '_' not in t:
                    continue
                return pretty(t), 'game', full
    return short, 'path', full


def thumbs(item, cfg):
    t = cfg.get('thumbnails', {})
    small = re.compile(t['small']) if t.get('small') else None
    large = re.compile(t['large']) if t.get('large') else None
    out = {}
    for r in item.get('references', []):
        if t.get('type') and r.get('type') != t['type']:
            continue
        n = r['name']
        if large and large.search(n) and 'large' not in out:
            out['large'] = r
        elif small and small.search(n) and 'small' not in out:
            out['small'] = r
    return out


def tex_dims(ref):
    tx = ref.get('texture') or {}
    return f"{tx['width']}x{tx['height']}" if tx.get('width') else None


def load_catalogs(specs):
    cats = []
    for spec in specs:
        label, _, path = spec.partition('=')
        if not path:
            sys.exit(f'--catalog expects BUILD=path, got {spec}')
        cats.append((label, json.loads(Path(path).read_text(encoding='utf-8'))))
    return cats


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--manifest', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--catalog', action='append', default=[], help='BUILD=path/to/catalog.json (repeat; list oldest first)')
    ap.add_argument('--map', default=str(Path(__file__).with_name('game_category_map.json')))
    ap.add_argument('--links')
    ap.add_argument('--overrides')
    ap.add_argument('--report')
    ap.add_argument('--image-base', help="set game.imageBase (e.g. 'img' for the R2 route); images are then <base>/<gameThumb>.<ext>")
    ap.add_argument('--image-ext', default=None, help='set game.imageExt (default webp)')
    ap.add_argument('--textures', action='append', default=[],
                    help="texture names (texture-export's textures.tsv / texture-export.tsv, or one name per line); items "
                         "with no thumbnail reference get thumbnails.byName from the map when that exact name is listed "
                         "(for builds whose item documents do not parse)")
    ap.add_argument('--skip-folder', action='append', default=[], help='skip items whose path starts with this (repeatable)')
    a = ap.parse_args(argv)
    if not a.catalog:
        ap.error('at least one --catalog is required')

    cfg = json.loads(Path(a.map).read_text(encoding='utf-8'))
    links = json.loads(Path(a.links).read_text(encoding='utf-8')) if a.links else {}
    overrides = json.loads(Path(a.overrides).read_text(encoding='utf-8')) if a.overrides else {}
    manifest = json.loads(Path(a.manifest).read_text(encoding='utf-8'))
    manifest['items'] = [i for i in manifest['items'] if i.get('origin') != 'game-data']
    for i in manifest['items']:  # undo an earlier link so a changed links file takes effect
        if i.get('origin') == 'curated-linked':
            for k in ('gamePath', 'gameItemType', 'gameBuilds', 'gameThumb', 'gameThumbLarge', 'origin'):
                i.pop(k, None)

    have = {c['id'] for c in manifest['categories']}
    for c in cfg.get('categories', []):
        if c['id'] not in have:
            manifest['categories'].append(c)
            have.add(c['id'])

    texture_names = set()
    for f in a.textures:
        for line in Path(f).read_text(encoding='utf-8').splitlines():
            n = line.split('\t', 1)[0].strip().lower()
            if n and n != 'name':
                texture_names.add(n)
    by_name = cfg.get('thumbnails', {}).get('byName', {})

    catalogs = load_catalogs(a.catalog)
    labels = [l for l, _ in catalogs]
    seen = defaultdict(dict)     # path -> {build: item}
    for label, cat in catalogs:
        for it in cat['items']:
            if any(it['path'].startswith(s) for s in a.skip_folder):
                continue
            seen[it['path']][label] = it

    link_by_path = {v: k for k, v in links.items()}
    curated = {i['id']: i for i in manifest['items']}
    for cid, p in links.items():
        if cid not in curated:
            print(f'warning: link target {cid} is not a curated item', file=sys.stderr)

    new_items, ids, stats = [], set(curated), Counter()
    for path in sorted(seen):
        by_build = seen[path]
        builds_here = [l for l in labels if l in by_build]
        parsed = [l for l in builds_here if by_build[l].get('item_type') != 'unparsed']
        latest = by_build[(parsed or builds_here)[-1]]   # an unparsed newer copy does not hide parsed data
        builds = [l for l in labels if l in by_build]
        base = path.rsplit('/', 1)[-1]
        rule = pick_rule(path, latest.get('item_type'), cfg)
        th = thumbs(latest, cfg)
        meta = {'gamePath': path, 'gameItemType': latest.get('item_type'), 'gameBuilds': builds}
        if th.get('small'):
            meta['gameThumb'] = th['small']['name']
        if th.get('large'):
            meta['gameThumbLarge'] = th['large']['name']
        if texture_names and 'gameThumb' not in meta:
            for key, field in (('small', 'gameThumb'), ('large', 'gameThumbLarge')):
                guess = by_name.get(key, '').format(file=base).lower()
                if guess and guess in texture_names:
                    meta[field] = guess
                    meta['gameThumbSource'] = 'file-name'
            if meta.get('gameThumbSource'):
                stats['thumb by file name'] += 1
        if path in link_by_path:
            c = curated[link_by_path[path]]
            c.update(meta)
            c['origin'] = 'curated-linked'
            stats['linked'] += 1
            continue
        name, src, full_name = derive_name(latest, base, cfg)
        item = {
            'id': f"{rule['category']}_{slug(base)}", 'name': name, 'category': rule['category'],
            'rarity': 'unconfirmed', 'price': None, 'currency': '', 'source': '', 'description': '',
            'tags': [f'build-{b}' for b in builds] + list(rule.get('tags', [])),
            'origin': 'game-data', 'nameSource': src, '_full': full_name, **meta,
        }
        if builds != labels:
            item['tags'].append(f'only-in-{builds[0]}' if len(builds) == 1 else 'partial-builds')
        if item['id'] in ids:
            item['id'] += '_' + slug(path)[-12:]
        ids.add(item['id'])
        for k, v in overrides.get(path, {}).items():
            item[k] = v
        new_items.append(item)
        stats[rule['category']] += 1

    # Same name twice in a category: add the variant number; if that still collides use the full path
    # name (kind words kept); as a last resort the whole file name. Overridden names are left alone.
    taken = Counter((i['category'], i['name']) for i in manifest['items'])
    groups = defaultdict(list)
    for i in new_items:
        groups[(i['category'], i['name'])].append(i)
    num = lambda i: (re.search(r'_(\d+)$', i['gamePath']) or [None, None])[1]
    for (cat, name), grp in groups.items():
        grp = [i for i in grp if 'name' not in overrides.get(i['gamePath'], {})]
        if len(grp) <= 1 and not taken[(cat, name)]:
            continue
        cands = [
            lambda i: f"{name} ({int(num(i))})" if num(i) else name,
            lambda i: f"{i['_full']} ({int(num(i))})" if num(i) else i['_full'],
            lambda i: i['gamePath'].rsplit('/', 1)[-1],
        ]
        for c in cands:
            names = [c(i) for i in grp]
            clash = any(taken[(cat, n)] for n in names)
            if len(set(names)) == len(grp) and not clash:
                for i, n in zip(grp, names):
                    i['name'] = n
                break
    for i in new_items:
        i.pop('_full', None)

    manifest['items'] += new_items
    note = ('Game-data items come straight from the game files (builds ' + ', '.join(labels) + '). Their rarity and price are not '
            'in the data, so they show as Unconfirmed with no price, and names marked nameSource "path" are derived from file paths.')
    notes = manifest.setdefault('game', {}).setdefault('notes', '')
    if 'Game-data items' not in notes:
        manifest['game']['notes'] = (notes + ' ' + note).strip()

    if a.image_base is not None:
        manifest['game']['imageBase'] = a.image_base
    if a.image_ext:
        manifest['game']['imageExt'] = a.image_ext
    head = {k: v for k, v in manifest.items() if k != 'items'}
    lines = json.dumps(head, indent=2, ensure_ascii=False)[:-2].rstrip()
    body = ',\n'.join('    ' + json.dumps(i, ensure_ascii=False) for i in manifest['items'])
    Path(a.out).write_text(f'{lines},\n  "items": [\n{body}\n  ]\n}}\n', encoding='utf-8')
    assert len({i['id'] for i in manifest['items']}) == len(manifest['items']), 'duplicate ids'

    rep = [f'Imported {len(new_items)} game items from {len(seen)} paths; linked {stats["linked"]} curated items.',
           f'Total items now: {len(manifest["items"])}', '']
    rep += [f'  {c:<16}{n}' for c, n in sorted(stats.items(), key=lambda x: -x[1]) if c != 'linked']
    rep += ['', 'Names from the game: %d, derived from paths: %d' % (
        sum(i['nameSource'] == 'game' for i in new_items), sum(i['nameSource'] == 'path' for i in new_items)),
        'With thumbnail reference: %d' % sum('gameThumb' in i for i in new_items)]
    text = '\n'.join(rep)
    print(text)
    if a.report:
        Path(a.report).write_text(text + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
