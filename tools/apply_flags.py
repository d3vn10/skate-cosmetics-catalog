#!/usr/bin/env python3
"""Merge detected item flags (e.g. reskate-backporter's special-effects.json) into data/item-flags.json.

  python3 -I tools/apply_flags.py FOUND.json [--flags data/item-flags.json] [--type specialEffects]
      [--label 'Special effects'] [--note 'Possible special effect'] [--min-confidence low|medium|high]
      [--manifest data/cosmetics.json] [--dry-run]

FOUND.json: {"<item game path or id>": {"reason": "...", "confidence": "high|medium|low", "note": "..."}}.
- New entries get status "suspected" (shown as unverified), note = the entry's note or --note, and the detector's
  reason/confidence kept as "evidence"/"confidence" (not shown on the site).
- Entries a person already set to "confirmed" or "none" are never changed (only their evidence is refreshed).
- Earlier "suspected" entries the detector no longer reports are removed; re-running is safe.
- --manifest checks every key against the items (exact id or game path) and lists unknown ones.
"""
import argparse, json, sys
from pathlib import Path

RANK = {'low': 0, 'medium': 1, 'high': 2}


def merge(cfg, found, flag_type, label=None, note='Possible special effect', min_conf='low'):
    """Returns (added, kept, removed) counts."""
    cfg.setdefault('types', {}).setdefault(flag_type, {'label': label or flag_type})
    items = cfg.setdefault('items', {})
    lower = {k.lower(): k for k in items}
    want = {}
    for key, f in found.items():
        if RANK.get(str(f.get('confidence', 'low')).lower(), 0) < RANK[min_conf]:
            continue
        want[lower.get(key.lower(), key)] = f
    added = kept = removed = 0
    for key, f in want.items():
        entry = items.setdefault(key, {})
        cur = entry.get(flag_type)
        evidence = {'evidence': f.get('reason', ''), 'confidence': f.get('confidence', '')}
        if cur and cur.get('status') in ('confirmed', 'none'):
            cur.update(evidence)
            kept += 1
            continue
        entry[flag_type] = {'status': 'suspected', 'note': (cur or {}).get('note') or f.get('note') or note, **evidence}
        added += 0 if cur else 1
        kept += 1 if cur else 0
    for key in list(items):
        cur = items[key].get(flag_type)
        if cur and cur.get('status') == 'suspected' and key not in want:
            del items[key][flag_type]
            removed += 1
            if not items[key]:
                del items[key]
    return added, kept, removed


def unknown_keys(cfg, manifest):
    known = set()
    for it in manifest.get('items', []):
        known.add(it['id'])
        if it.get('gamePath'):
            known.add(it['gamePath'].lower())
    return sorted(k for k in cfg.get('items', {}) if k not in known and k.lower() not in known)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('found')
    ap.add_argument('--flags', default='data/item-flags.json')
    ap.add_argument('--type', default='specialEffects')
    ap.add_argument('--label', default='Special effects')
    ap.add_argument('--note', default='Possible special effect')
    ap.add_argument('--min-confidence', choices=list(RANK), default='low')
    ap.add_argument('--manifest')
    ap.add_argument('--dry-run', action='store_true')
    a = ap.parse_args(argv)

    path = Path(a.flags)
    cfg = json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}
    found = json.loads(Path(a.found).read_text(encoding='utf-8'))
    added, kept, removed = merge(cfg, found, a.type, a.label, a.note, a.min_confidence)
    print(f'{added} added, {kept} kept or refreshed, {removed} removed')
    if a.manifest:
        missing = unknown_keys(cfg, json.loads(Path(a.manifest).read_text(encoding='utf-8')))
        for k in missing[:30]:
            print(f'  no item: {k}')
        if missing:
            print(f'{len(missing)} keys match no item')
    if not a.dry_run:
        path.write_text(json.dumps(cfg, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    return 0


if __name__ == '__main__':
    sys.exit(main())
