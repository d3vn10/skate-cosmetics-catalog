#!/usr/bin/env python3
"""Apply district box data (data/district_boxes.json) to the site manifest.

Writes into the manifest:
  districts[]       {id, name, icon}
  boxes[]           {id, name, district, level, price, currency, poolSize, poolFound}
  items[].district  {id, level, box}   for every item found in a box pool

Pool entries may be game paths (items/...), site item ids, or game file names.
--pools merges extra pools (e.g. found in game data) before applying:
  {"<box id>": [paths...]}  or  [{"box": "<box id or name>", "district": "...", "items": [...]}]
--write-boxes saves the merged pools back into the boxes file.
Re-running is safe: district tags from earlier runs are cleared first.
"""
import argparse, json, sys
from pathlib import Path


def norm(s):
    return ''.join(ch for ch in str(s).lower() if ch.isalnum())


def box_levels(district):
    first = district.get('firstLevel', 1)
    return [b.get('level', first + i) for i, b in enumerate(district.get('boxes', []))]


def merge_pools(cfg, pools):
    """Merge pools into cfg boxes. Returns list of unmatched pool keys."""
    by_key = {}
    for d in cfg['districts']:
        for b in d['boxes']:
            by_key[b['id']] = b
            by_key[(norm(d['id']), norm(b['name']))] = b
            by_key[(norm(d['name']), norm(b['name']))] = b
    entries = pools.items() if isinstance(pools, dict) else [((p.get('district'), p.get('box')), p.get('items', [])) for p in pools]
    missing = []
    for key, items in entries:
        if isinstance(key, tuple):
            dist, name = key
            b = by_key.get(name) or by_key.get((norm(dist or ''), norm(name or ''))) \
                or by_key.get((norm(dist or ''), norm(name or '') + 'box'))
        else:
            b = by_key.get(key)
        if not b:
            missing.append(str(key)); continue
        for it in items:
            if it not in b['items']:
                b['items'].append(it)
    return missing


def apply(manifest, cfg):
    items = manifest.get('items', [])
    index = {}
    for it in items:
        it.pop('district', None)
        for k in (it.get('id'), it.get('gamePath'), (it.get('gamePath') or '').rsplit('/', 1)[-1]):
            if k:
                index.setdefault(k, it)
    currency = cfg.get('currency', '')
    districts, boxes, report = [], [], []
    for d in cfg['districts']:
        districts.append({'id': d['id'], 'name': d['name'], 'icon': d.get('icon', '')})
        for b, level in zip(d['boxes'], box_levels(d)):
            found, unknown = 0, []
            for ref in b.get('items', []):
                it = index.get(ref) or index.get(str(ref).rsplit('/', 1)[-1])
                if not it:
                    unknown.append(ref); continue
                prev = it.get('district')
                if prev and prev['box'] != b['id']:
                    report.append(f"note: {it['id']} in {prev['box']} and {b['id']}; keeping the lower level")
                    if prev['level'] <= level:
                        found += 1; continue
                it['district'] = {'id': d['id'], 'level': level, 'box': b['id']}
                found += 1
            boxes.append({'id': b['id'], 'name': b['name'], 'district': d['id'], 'level': level,
                          'price': b.get('price'), 'currency': b.get('currency', currency),
                          'poolSize': b.get('poolSize'), 'poolFound': found})
            size = b.get('poolSize')
            line = f"{b['id']}: level {level}, {found}/{size if size is not None else '?'} items"
            if unknown:
                line += f", {len(unknown)} not in catalog (e.g. {unknown[0]})"
            report.append(line)
    manifest['districts'] = districts
    manifest['boxes'] = boxes
    return report


def dump_manifest(manifest):
    """Same layout as import_game_catalog.py: header indented, one item per line."""
    head = {k: v for k, v in manifest.items() if k != 'items'}
    lines = json.dumps(head, indent=2, ensure_ascii=False)[:-2].rstrip()
    body = ',\n'.join('    ' + json.dumps(i, ensure_ascii=False) for i in manifest.get('items', []))
    return f'{lines},\n  "items": [\n{body}\n  ]\n}}\n'


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--manifest', default='data/cosmetics.json')
    ap.add_argument('--boxes', default='data/district_boxes.json')
    ap.add_argument('--pools', help='JSON pools to merge (see above)')
    ap.add_argument('--write-boxes', action='store_true', help='save merged pools into --boxes')
    ap.add_argument('--out', help='output manifest (default: overwrite --manifest)')
    a = ap.parse_args(argv)
    manifest = json.loads(Path(a.manifest).read_text(encoding='utf-8'))
    cfg = json.loads(Path(a.boxes).read_text(encoding='utf-8'))
    if a.pools:
        missing = merge_pools(cfg, json.loads(Path(a.pools).read_text(encoding='utf-8')))
        for m in missing:
            print(f'warning: pool {m} matches no box', file=sys.stderr)
        if a.write_boxes:
            Path(a.boxes).write_text(json.dumps(cfg, indent=2) + '\n', encoding='utf-8')
    for line in apply(manifest, cfg):
        print(line)
    Path(a.out or a.manifest).write_text(dump_manifest(manifest), encoding='utf-8')


if __name__ == '__main__':
    main()
