#!/usr/bin/env python3
"""Upload a folder of images to a Cloudflare R2 bucket (S3 API), keeping relative paths as object keys.

  R2_ACCOUNT_ID=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=... \\
    python3 -I tools/upload_images.py WEBP_DIR --bucket skate-cosmetics-images [--prefix ''] [--dry-run]

Credentials come only from the environment (an R2 API token limited to Object Read & Write on this bucket).
Objects that already exist with the same size are skipped, so reruns only send what changed. Needs boto3.
"""
import argparse, mimetypes, os, sys
from pathlib import Path

TYPES = {'.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg'}


def plan(root, existing, prefix=''):
    """[(path, key, size, action)] where action is 'upload' or 'skip' (same size already in the bucket)."""
    out = []
    for p in sorted(Path(root).rglob('*')):
        if not p.is_file():
            continue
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
    a = ap.parse_args(argv)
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
