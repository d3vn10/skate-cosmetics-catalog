#!/usr/bin/env python3
"""Download remote item images into the site so it no longer depends on other hosts.

Reads a catalog manifest, downloads every http(s) URL found in the chosen image
fields, saves each file under --out-dir and rewrites the manifest to point at the
local copy. Files already downloaded are reused. Standard library only.

Examples:
  python3 tools/fetch_art.py                                   # all items, thumbnail + thumbnailLarge
  python3 tools/fetch_art.py --only hats_jazz_bucket_hat        # one item
  python3 tools/fetch_art.py --fields thumbnail --dry-run       # show what would be fetched
  python3 tools/fetch_art.py --manifest other.json --out-dir assets/other --write-to local.json
"""
import argparse, hashlib, json, mimetypes, os, sys, time, urllib.request

EXT_FOR_TYPE = {'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/avif': '.avif', 'image/gif': '.gif'}


def parse_args():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--manifest', default='data/cosmetics.json', help='manifest to read (default: %(default)s)')
    p.add_argument('--write-to', help='manifest to write (default: overwrite --manifest)')
    p.add_argument('--site-root', default='.', help='folder the manifest paths are relative to (default: %(default)s)')
    p.add_argument('--out-dir', default='assets/thumbs', help='where images go, relative to --site-root (default: %(default)s)')
    p.add_argument('--fields', nargs='+', default=['thumbnail', 'thumbnailLarge'], help='item fields holding image URLs')
    p.add_argument('--only', nargs='+', metavar='ID', help='only these item ids')
    p.add_argument('--timeout', type=float, default=30, help='seconds per download (default: %(default)s)')
    p.add_argument('--delay', type=float, default=0.2, help='seconds between downloads (default: %(default)s)')
    p.add_argument('--user-agent', default='cosmetics-catalog-art-fetcher/1.0')
    p.add_argument('--dry-run', action='store_true', help='list downloads without fetching or writing')
    return p.parse_args()


def local_name(item_id, field, url, content_type):
    # Stable name: item id + field + short URL hash, so a changed URL gets a new file.
    digest = hashlib.sha1(url.encode()).hexdigest()[:8]
    ext = EXT_FOR_TYPE.get((content_type or '').split(';')[0].strip()) \
        or mimetypes.guess_extension((content_type or '').split(';')[0].strip() or '') \
        or os.path.splitext(url.split('?')[0])[1] or '.img'
    return f'{item_id}_{field}_{digest}{ext}'


def main():
    a = parse_args()
    data = json.load(open(a.manifest, encoding='utf-8'))
    out_abs = os.path.join(a.site_root, a.out_dir)
    os.makedirs(out_abs, exist_ok=True)
    cache = {}  # url -> local relative path (items often share one image)
    done = failed = skipped = 0

    for item in data.get('items', []):
        if a.only and item.get('id') not in a.only:
            continue
        for field in a.fields:
            url = item.get(field)
            if not isinstance(url, str) or not url.startswith(('http://', 'https://')):
                skipped += 1
                continue
            if url in cache:
                item[field] = cache[url]
                continue
            if a.dry_run:
                print(f'would fetch {item["id"]}.{field}: {url}')
                continue
            try:
                req = urllib.request.Request(url, headers={'User-Agent': a.user_agent})
                with urllib.request.urlopen(req, timeout=a.timeout) as r:
                    ctype = r.headers.get('Content-Type', '')
                    if not ctype.startswith('image/'):
                        raise ValueError(f'not an image ({ctype or "no content type"})')
                    body = r.read()
                name = local_name(item['id'], field, url, ctype)
                with open(os.path.join(out_abs, name), 'wb') as f:
                    f.write(body)
                rel = f'{a.out_dir.rstrip("/")}/{name}'
                cache[url] = item[field] = rel
                done += 1
                print(f'ok   {item["id"]}.{field} -> {rel} ({len(body):,} bytes)')
                time.sleep(a.delay)
            except Exception as e:  # keep the remote URL so the site still works
                failed += 1
                print(f'FAIL {item["id"]}.{field}: {e}', file=sys.stderr)

    if not a.dry_run:
        with open(a.write_to or a.manifest, 'w', encoding='utf-8') as f:
            json.dump(data, f, indent=2, ensure_ascii=False)
    print(f'{done} downloaded, {failed} failed, {skipped} fields without a remote URL')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
