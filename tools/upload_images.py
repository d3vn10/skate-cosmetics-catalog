#!/usr/bin/env python3
"""Upload a folder of images to a Cloudflare R2 bucket (S3 API), keeping relative paths as object keys.

  R2_ACCOUNT_ID=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=... \\
    python3 -I tools/upload_images.py WEBP_DIR --bucket skate-cosmetics-images [--prefix ''] [--dry-run]

Credentials come only from the environment (an R2 API token limited to Object Read & Write on this bucket).
Objects that already exist with the same size are skipped, so reruns only send what changed. Needs boto3.

Without an API token, use wrangler (after `npx wrangler login`): it uploads everything in one call, 20 at a time,
and overwrites existing objects:

  python3 -I tools/upload_images.py WEBP_DIR --bucket skate-cosmetics-images --wrangler [--dry-run]
"""
import argparse, json, mimetypes, os, subprocess, sys, tempfile
from pathlib import Path

TYPES = {'.webp': 'image/webp', '.avif': 'image/avif', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
         '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json'}


def image_files(root):
    """Files under root, skipping hidden ones (e.g. prepare_images' settings stamp)."""
    root = Path(root)
    return [p for p in sorted(root.rglob('*'))
            if p.is_file() and not any(part.startswith('.') for part in p.relative_to(root).parts)]


def plan(root, existing, prefix=''):
    """[(path, key, size, action)] where action is 'upload' or 'skip' (same size already in the bucket)."""
    out = []
    for p in image_files(root):
        key = prefix + p.relative_to(root).as_posix()
        size = p.stat().st_size
        out.append((p, key, size, 'skip' if existing.get(key) == size else 'upload'))
    return out


def list_existing(client, bucket, prefix):
    existing, token = {}, None
    while True:
        kw = {'Bucket': bucket, 'Prefix': prefix}
        if token:
            kw['ContinuationToken'] = token
        r = client.list_objects_v2(**kw)
        for o in r.get('Contents', []):
            existing[o['Key']] = o['Size']
        if not r.get('IsTruncated'):
            return existing
        token = r['NextContinuationToken']


def wrangler_list(root, prefix=''):
    """The [{key, file}] list that `wrangler r2 bulk put --filename` reads."""
    root = Path(root)
    return [{'key': prefix + p.relative_to(root).as_posix(), 'file': str(p)} for p in image_files(root)]


def run_wrangler(folder, bucket, prefix, dry_run):
    entries = wrangler_list(folder, prefix)
    print(f'{len(entries)} files to upload with wrangler')
    if dry_run or not entries:
        return 0
    types = {TYPES.get(Path(e['file']).suffix.lower()) for e in entries}
    if len(types) != 1 or None in types:
        sys.exit('wrangler mode needs one image type in the folder (all .webp or all .png)')
    with tempfile.TemporaryDirectory() as d:
        lst = Path(d) / 'list.json'
        lst.write_text(json.dumps(entries))
        cmd = ['npx', '--yes', 'wrangler@4', 'r2', 'bulk', 'put', bucket, '--filename', str(lst), '--remote',
               '--content-type', types.pop(), '--cache-control', 'public, max-age=86400']
        return subprocess.call(cmd, shell=(os.name == 'nt'))


def make_client():
    import boto3
    try:
        account, key, secret = (os.environ[k] for k in ('R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'))
    except KeyError as e:
        sys.exit(f'set {e.args[0]} in the environment')
    return boto3.client('s3', endpoint_url=f'https://{account}.r2.cloudflarestorage.com',
                        aws_access_key_id=key, aws_secret_access_key=secret, region_name='auto')


def main(argv=None, client=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('folder')
    ap.add_argument('--bucket', required=True)
    ap.add_argument('--prefix', default='')
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--wrangler', action='store_true', help='upload with `wrangler r2 bulk put` (needs `wrangler login`, no API token)')
    a = ap.parse_args(argv)
    if a.wrangler:
        return run_wrangler(a.folder, a.bucket, a.prefix, a.dry_run)
    client = client or make_client()
    items = plan(a.folder, list_existing(client, a.bucket, a.prefix), a.prefix)
    todo = [i for i in items if i[3] == 'upload']
    print(f'{len(items)} files, {len(todo)} to upload, {len(items) - len(todo)} already there')
    if a.dry_run:
        return 0
    for n, (p, key, size, _) in enumerate(todo, 1):
        ctype = TYPES.get(p.suffix.lower()) or mimetypes.guess_type(p.name)[0] or 'application/octet-stream'
        with open(p, 'rb') as f:
            client.put_object(Bucket=a.bucket, Key=key, Body=f, ContentType=ctype)
        if n % 250 == 0:
            print(f'  {n}/{len(todo)}')
    print('done')
    return 0


if __name__ == '__main__':
    sys.exit(main())
