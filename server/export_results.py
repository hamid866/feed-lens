#!/usr/bin/env python3
"""Writes the collected sessions to a CSV file for the analysis (one row per participant).

Usage:  python3 export_results.py results.csv        (set MIRROR_DATA if the data folder is not ./data)
"""
import csv
import json
import os
import sqlite3
import sys
from pathlib import Path

DATA = Path(os.environ.get('MIRROR_DATA', Path(__file__).resolve().parent / 'data'))
IDS = ['t1', 'f1', 'f2', 'f3', 's']


def taps(event):
    """Taps on a post's link. Sessions from before links existed have none."""
    value = event.get('link_taps')
    return value if isinstance(value, int) else 0


def row_of(code, grp, raw):
    r = json.loads(raw)
    ev = r.get('feed_events', [])
    seen = [e for e in ev if e['seen']]
    camp = [e for e in ev if e['campaign']]
    camp_seen = [e for e in camp if e['seen']]
    q = r.get('questions') or {}
    out = {'participant_code': code, 'study': r.get('study', ''), 'group': grp, 'stopped_early': r.get('stopped_early'),
           'session_start': r.get('session_start'), 'session_end': r.get('session_end'),
           'donated': bool((r.get('consent') or {}).get('donation')), 'open_data_ok': bool((r.get('consent') or {}).get('open_data')),
           'posts_seen': len(seen), 'campaign_posts_seen': len(camp_seen),
           'campaign_posts_liked': sum(1 for e in camp_seen if e['liked']),
           'normal_posts_seen': len(seen) - len(camp_seen),
           'link_taps': sum(taps(e) for e in ev),
           'campaign_dwell_ms_mean': round(sum(e['dwell_ms'] for e in camp_seen) / len(camp_seen)) if camp_seen else '',
           'normal_dwell_ms_mean': round(sum(e['dwell_ms'] for e in seen if not e['campaign']) / max(1, len(seen) - len(camp_seen))) if len(seen) > len(camp_seen) else ''}
    for which in ('before', 'after'):
        block = r.get(which) or {}
        for i in IDS:
            out['%s_%s' % (which, i)] = block.get(i, '')
    for k in ('campaign_noticed', 'accuracy', 'discomfort', 'hours_short_video', 'age_range', 'gender'):
        out['q_' + k] = q.get(k, '')
    d = r.get('donation') or {}
    out['donation_sources'] = ','.join(d.get('sources', []))
    return out


def main():
    target = sys.argv[1] if len(sys.argv) > 1 else 'results.csv'
    db = sqlite3.connect(str(DATA / 'mirror.db'))
    rows = [row_of(c, g, j) for c, g, j in db.execute('SELECT code, grp, json FROM results ORDER BY created')]
    if not rows:
        print('No sessions yet.')
        return
    with open(target, 'w', newline='', encoding='utf-8') as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    print('Wrote %d rows to %s' % (len(rows), target))


if __name__ == '__main__':
    main()
