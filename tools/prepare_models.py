#!/usr/bin/env python3
"""Optimize glTF/GLB models for the web viewer with glTF Transform (`gltf-transform optimize`).

  python3 -I tools/prepare_models.py RAW_DIR WEB_DIR [--names-from data/cosmetics.json]
      [--compress meshopt|draco|quantize|none] [--texture-compress webp|avif|ktx2|auto|none]
      [--texture-size 1024] [--simplify-ratio 0] [--simplify-error 0.0001] [--size REGEX=N ...]
      [--extra ARG ...] [--cli 'npx -y @gltf-transform/cli@4'] [--overwrite] [--dry-run]

- Every .glb/.gltf under RAW_DIR is written to WEB_DIR as .glb at the same relative path.
- Defaults: meshopt geometry compression, WebP textures, longest texture side 1024, no simplification.
  The site's viewer (<model-viewer>) decodes meshopt and Draco on its own.
- --size REGEX=N sets the texture size per relative path (first match wins), e.g. --size 'build-kit/=2048'.
- --names-from only converts models an item references (its gameModel, or --names-key fields).
- --extra passes any other optimize option through, e.g. --extra=--join=false --extra=--palette=false.
- Re-running skips outputs newer than their input made with the same settings (stamp in WEB_DIR/.prepare_models.json).
Needs Node.js (npx downloads the CLI on first use). Prints total size before and after.
"""
import argparse, json, re, shlex, subprocess, sys
from pathlib import Path

EXTS = {'.glb', '.gltf'}
STAMP = '.prepare_models.json'


def parse_sizes(rules):
    out = []
    for r in rules:
        pat, sep, n = r.rpartition('=')
        if not sep or not pat or not n.isdigit():
            raise ValueError(f'bad --size rule {r!r}, expected REGEX=N')
        out.append((re.compile(pat), int(n)))
    return out


def texture_size(rel, sizes, default):
    for pat, n in sizes:
        if pat.search(rel):
            return n
    return default


def model_files(root):
    root = Path(root)
    return [p for p in sorted(root.rglob('*'))
            if p.is_file() and p.suffix.lower() in EXTS
            and not any(part.startswith('.') for part in p.relative_to(root).parts)]


def manifest_names(path, keys):
    items = json.loads(Path(path).read_text(encoding='utf-8')).get('items', [])
    return {str(it[k]).lower() for it in items for k in keys if it.get(k)}


def optimize_args(opts, tex_size):
    """gltf-transform optimize options for one model."""
    a = ['--compress', 'false' if opts.compress == 'none' else opts.compress,
         '--texture-compress', 'false' if opts.texture_compress == 'none' else opts.texture_compress,
         '--texture-size', str(tex_size)]
    if opts.simplify_ratio > 0:
        a += ['--simplify', 'true', '--simplify-ratio', str(opts.simplify_ratio), '--simplify-error', str(opts.simplify_error)]
    else:
        a += ['--simplify', 'false']
    return a + list(opts.extra)


def plan(src_root, dst_root, opts, names=None, stamp=None):
    """[(src, dst, rel, args, action)]; action is 'convert' or 'skip'."""
    sizes = parse_sizes(opts.size)
    stamp = stamp or {}
    out = []
    for p in model_files(src_root):
        rel = p.relative_to(src_root).with_suffix('').as_posix()
        if names is not None and rel.lower() not in names:
            continue
        dst = Path(dst_root) / (rel + '.glb')
        args = optimize_args(opts, texture_size(rel, sizes, opts.texture_size))
        fresh = (not opts.overwrite and dst.exists() and dst.stat().st_mtime >= p.stat().st_mtime
                 and stamp.get(rel) == args)
        out.append((p, dst, rel, args, 'skip' if fresh else 'convert'))
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('src_dir')
    ap.add_argument('out_dir')
    ap.add_argument('--compress', choices=['meshopt', 'draco', 'quantize', 'none'], default='meshopt')
    ap.add_argument('--texture-compress', choices=['webp', 'avif', 'ktx2', 'auto', 'none'], default='webp')
    ap.add_argument('--texture-size', type=int, default=1024)
    ap.add_argument('--size', action='append', default=[], help='REGEX=N texture size per relative path')
    ap.add_argument('--simplify-ratio', type=float, default=0.0, help='0 = keep all vertices')
    ap.add_argument('--simplify-error', type=float, default=0.0001)
    ap.add_argument('--names-from', help='manifest; only models items reference')
    ap.add_argument('--names-key', action='append', default=[], help='item field naming the model (default gameModel)')
    ap.add_argument('--extra', action='append', default=[], help='extra gltf-transform optimize option')
    ap.add_argument('--cli', default='npx -y @gltf-transform/cli@4', help='command that runs gltf-transform')
    ap.add_argument('--overwrite', action='store_true')
    ap.add_argument('--dry-run', action='store_true')
    opts = ap.parse_args(argv)
    try:
        parse_sizes(opts.size)
    except ValueError as e:
        ap.error(str(e))

    out_root = Path(opts.out_dir)
    stamp_path = out_root / STAMP
    stamp = json.loads(stamp_path.read_text(encoding='utf-8')) if stamp_path.exists() else {}
    names = manifest_names(opts.names_from, opts.names_key or ['gameModel']) if opts.names_from else None
    jobs = plan(opts.src_dir, out_root, opts, names, stamp)
    todo = [j for j in jobs if j[4] == 'convert']
    print(f'{len(jobs)} models, {len(todo)} to convert, {len(jobs) - len(todo)} up to date')
    if opts.dry_run:
        for src, dst, rel, args, _ in todo:
            print(f'  {rel}: {" ".join(args)}')
        return 0

    cli = shlex.split(opts.cli, posix=(sys.platform != 'win32'))
    failed = 0
    for src, dst, rel, args, _ in todo:
        dst.parent.mkdir(parents=True, exist_ok=True)
        r = subprocess.run(cli + ['optimize', str(src), str(dst)] + args, capture_output=True, text=True,
                           shell=(sys.platform == 'win32'))
        if r.returncode != 0 or not dst.exists():
            failed += 1
            print(f'FAILED {rel}: {(r.stderr or r.stdout).strip()[-400:]}', file=sys.stderr)
            continue
        stamp[rel] = args
        print(f'  {rel}: {src.stat().st_size / 1024:.0f} KiB -> {dst.stat().st_size / 1024:.0f} KiB')
        out_root.mkdir(parents=True, exist_ok=True)
        stamp_path.write_text(json.dumps(stamp, indent=1, sort_keys=True), encoding='utf-8')

    done = [j for j in jobs if j[1].exists()]
    before = sum(j[0].stat().st_size for j in done)
    after = sum(j[1].stat().st_size for j in done)
    if done:
        print(f'total {before / 2**20:.1f} MiB -> {after / 2**20:.1f} MiB ({100 * after / max(before, 1):.0f}%)')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
