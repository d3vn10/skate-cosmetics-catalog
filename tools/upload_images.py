#!/usr/bin/env python3
"""Upload a folder of images to a Cloudflare R2 bucket (S3 API), keeping relative paths as object keys.

  R2_ACCOUNT_ID=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=... \\
    python3 -I tools/upload_images.py WEBP_DIR --bucket skate-cosmetics-images [--prefix ''] [--dry-run]

Credentials come only from the environment (an R2 API token limited to Object Read & Write on this bucket).
Objects that already exist with the same size are skipped, so reruns only send what changed. Needs boto3.

Without an API token, use wrangler (after `npx wrangler login`). It uploads in batches (--batch), retries a failed
batch with backoff (--retries, --retry-wait) and records finished batches in a hidden state file in the folder,
so a rerun only sends new or changed files:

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


def state_path(folder, bucket):
    return Path(folder) / f'.uploaded-{bucket}.json'   # hidden, so never uploaded itself


def run_wrangler(folder, bucket, prefix, dry_run, batch=200, retries=4, wait=10, runner=None):
    """Upload in batches with `wrangler r2 bulk put`. Each finished batch is recorded in a hidden state file
    in the folder, so a rerun only sends new or changed files; a failed batch is retried with backoff."""
    entries = wrangler_list(folder, prefix)
    state_file = state_path(folder, bucket)
    done = json.loads(state_file.read_text()) if state_file.exists() else {}
    sig = lambda e: [os.stat(e['file']).st_size, os.stat(e['file']).st_mtime_ns]
    todo = [e for e in entries if done.get(e['key']) != sig(e)]
    print(f'{len(entries)} files, {len(todo)} to upload with wrangler, {len(entries) - len(todo)} done earlier')
    if dry_run or not todo:
        return 0
    types = {TYPES.get(Path(e['file']).suffix.lower()) for e in todo}
    if len(types) != 1 or None in types:
        sys.exit('wrangler mode needs one image type in the folder (all .webp or all .png)')
    ctype = types.pop()
    runner = runner or (lambda cmd: subprocess.call(cmd, shell=(os.name == 'nt')))
    import time
    with tempfile.TemporaryDirectory() as d:
        lst = Path(d) / 'list.json'
        for start in range(0, len(todo), batch):
            chunk = todo[start:start + batch]
            lst.write_text(json.dumps(chunk))
            cmd = ['npx', '--yes', 'wrangler@4', 'r2', 'bulk', 'put', bucket, '--filename', str(lst), '--remote',
                   '--content-type', ctype, '--cache-control', 'public, max-age=86400']
            for attempt in range(retries + 1):
                if runner(cmd) == 0:
                    break
                if attempt == retries:
                    print(f'batch at {start} failed {retries + 1} times; rerun to continue', file=sys.stderr)
                    return 1
                delay = wait * 3 ** attempt
                print(f'batch at {start} failed, retrying in {delay}s', file=sys.stderr)
                time.sleep(delay)
            for e in chunk:
                done[e['key']] = sig(e)
            state_file.write_text(json.dumps(done))
            print(f'  {min(start + batch, len(todo))}/{len(todo)}')
    return 0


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
    ap.add_argument('--batch', type=int, default=200, help='wrangler: files per bulk put call')
    ap.add_argument('--retries', type=int, default=4, help='wrangler: retries per failed batch (backoff 10s, 30s, 90s, ...)')
    ap.add_argument('--retry-wait', type=int, default=10, help='wrangler: first retry delay in seconds')
    a = ap.parse_args(argv)
    if a.wrangler:
        return run_wrangler(a.folder, a.bucket, a.prefix, a.dry_run, a.batch, a.retries, a.retry_wait)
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
