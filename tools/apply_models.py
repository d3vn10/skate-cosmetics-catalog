#!/usr/bin/env python3
"""Link 3D models to items: sets items[].gameModel for every item whose model exists.

  python3 -I tools/apply_models.py MODELS [--manifest data/cosmetics.json] [--out data/cosmetics.json]
      [--key gamePath] [--model-base 3d] [--model-ext glb] [--dry-run]

MODELS is a folder of models (e.g. prepare_models' output) or a text file with one model key per line.
A model's key is its path relative to the folder without the extension, e.g. items/cust_hats/own_hat_x.
It matches an item when it equals the item's --key field (default gamePath; id or gameThumb also work),
case-insensitive and exact only. The item then gets gameModel = <key>, and the site loads
<game.modelBase>/<key>.<game.modelExt> (the Worker serves /3d/<key>.glb from the bucket's models/ prefix).
--model-base / --model-ext set game.modelBase / game.modelExt. Re-running is safe: earlier links are cleared first.
Run it again after import_game_catalog.py, because the import rebuilds game items.
"""
import argparse, json, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from apply_boxes import dump_manifest  # noqa: E402  same manifest layout as the other tools

EXTS = {'.glb', '.gltf'}


def model_keys(src):
    p = Path(src)
    if p.is_dir():
        return {f.relative_to(p).with_suffix('').as_posix() for f in p.rglob('*')
                if f.is_file() and f.suffix.lower() in EXTS
                and not any(part.startswith('.') for part in f.relative_to(p).parts)}
    keys = set()
    for line in p.read_text(encoding='utf-8').splitlines():
        line = line.strip()
        if line and not line.startswith('#'):
            keys.add(line[:-len(Path(line).suffix)] if Path(line).suffix.lower() in EXTS else line)
    return keys


def apply(manifest, keys, key_field='gamePath', base=None, ext=None):
    """Returns (linked count, unmatched keys)."""
    by_key = {k.lower(): k for k in keys}
    linked, used = 0, set()
    for it in manifest.get('items', []):
        it.pop('gameModel', None)
        v = it.get(key_field)
        k = by_key.get(str(v).lower()) if v else None
        if k:
            it['gameModel'] = k
            used.add(k)
            linked += 1
    game = manifest.setdefault('game', {})
    if base is not None:
        game['modelBase'] = base
    if ext is not None:
        game['modelExt'] = ext
    return linked, sorted(set(keys) - used)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('models')
    ap.add_argument('--manifest', default='data/cosmetics.json')
    ap.add_argument('--out')
    ap.add_argument('--key', default='gamePath', help='item field a model key must equal')
    ap.add_argument('--model-base')
    ap.add_argument('--model-ext')
    ap.add_argument('--dry-run', action='store_true')
    a = ap.parse_args(argv)

    manifest = json.loads(Path(a.manifest).read_text(encoding='utf-8'))
    linked, unmatched = apply(manifest, model_keys(a.models), a.key, a.model_base, a.model_ext)
    print(f'{linked} items linked to a model, {len(unmatched)} models matched no item')
    for k in unmatched[:20]:
        print(f'  no item: {k}')
    if not a.dry_run:
        Path(a.out or a.manifest).write_text(dump_manifest(manifest), encoding='utf-8')
    return 0


if __name__ == '__main__':
    sys.exit(main())
