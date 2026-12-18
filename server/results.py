"""What the researcher sees about the finished sessions: totals per group, and the files for the analysis.

The screen shows group totals only. The downloads have one row per participant (or per post and participant),
under the random participant code. No email address exists anywhere in these data.
"""
import csv
import io
import json

import export_results

STATEMENTS = ['t1', 'f1', 'f2', 'f3', 's']


def _mean(values):
    values = [v for v in values if isinstance(v, (int, float))]
    return round(sum(values) / len(values), 2) if values else None


def _rows(db, lock, study):
    """[(code, group, record)] of one study; study '' means all sessions, 'none' those outside any study."""
    with lock:
        found = db.execute('SELECT code, grp, json FROM results ORDER BY created').fetchall()
    out = []
    for code, grp, raw in found:
        record = json.loads(raw)
        if study == '' or (study == 'none' and not record.get('study')) or record.get('study') == study:
            out.append((code, grp, record))
    return out


def _group(name, sessions, assigned):
    finished = [r for r in sessions if not r.get('stopped_early')]
    events = [r.get('feed_events', []) for r in sessions]

    def per_person(pick, value):
        return _mean([_mean([value(e) for e in ev if pick(e)]) for ev in events])

    def change(key):
        both = [(r['before'][key], r['after'][key]) for r in finished
                if isinstance(r.get('before'), dict) and isinstance(r.get('after'), dict)
                and isinstance(r['before'].get(key), (int, float)) and isinstance(r['after'].get(key), (int, float))]
        return {'before': _mean([b for b, _ in both]), 'after': _mean([a for _, a in both]), 'change': _mean([a - b for b, a in both])}

    questions = [r.get('questions') or {} for r in finished]
    noticed = [q.get('campaign_noticed') for q in questions if q.get('campaign_noticed')]
    discomfort = [q.get('discomfort') for q in questions if isinstance(q.get('discomfort'), (int, float))]
    return {
        'name': name, 'assigned': assigned, 'sessions': len(sessions), 'finished': len(finished), 'stopped': len(sessions) - len(finished),
        'posts_seen': _mean([sum(1 for e in ev if e['seen']) for ev in events]),
        'campaign_seen': _mean([sum(1 for e in ev if e['seen'] and e['campaign']) for ev in events]),
        'seconds_campaign': None if per_person(lambda e: e['seen'] and e['campaign'], lambda e: e['dwell_ms']) is None
        else round(per_person(lambda e: e['seen'] and e['campaign'], lambda e: e['dwell_ms']) / 1000, 1),
        'seconds_other': None if per_person(lambda e: e['seen'] and not e['campaign'], lambda e: e['dwell_ms']) is None
        else round(per_person(lambda e: e['seen'] and not e['campaign'], lambda e: e['dwell_ms']) / 1000, 1),
        'liked_campaign': per_person(lambda e: e['seen'] and e['campaign'], lambda e: 100 if e['liked'] else 0),
        'liked_other': per_person(lambda e: e['seen'] and not e['campaign'], lambda e: 100 if e['liked'] else 0),
        'target': change('t1'), 'slider': change('s'),
        'fillers': _mean([_mean([change_one(r, k) for k in ('f1', 'f2', 'f3')]) for r in finished]),
        'noticed_yes': round(100 * noticed.count('yes') / len(noticed)) if noticed else None,
        'discomfort': _mean(discomfort), 'discomfort_high': sum(1 for d in discomfort if d >= 4),
        'link_people': sum(1 for ev in events if any(export_results.taps(e) for e in ev)),
        'link_taps': sum(export_results.taps(e) for ev in events for e in ev),
        'donated': sum(1 for r in sessions if (r.get('consent') or {}).get('donation')),
    }


def change_one(record, key):
    before, after = record.get('before') or {}, record.get('after') or {}
    if isinstance(before.get(key), (int, float)) and isinstance(after.get(key), (int, float)):
        return after[key] - before[key]
    return None


def summary(db, lock, studies, study):
    rows = _rows(db, lock, study)
    chosen = studies.get(study) if study not in ('', 'none') else None
    with lock:
        assigned = dict(db.execute('SELECT grp, COUNT(*) FROM study_alloc WHERE study=? GROUP BY grp', (study,)).fetchall()) if chosen else {}
    names = [g['name'] for g in chosen['groups']] if chosen else []
    names += [g for g in sorted({grp for _, grp, _ in rows}) if g not in names]
    groups = [_group(name, [r for _, grp, r in rows if grp == name], assigned.get(name, 0)) for name in names]
    return {'groups': groups, 'sessions': len(rows), 'assigned': sum(assigned.values()) if chosen else None}


def _safe(value):
    """A spreadsheet must not read a participant's own words as a formula."""
    if isinstance(value, str) and value[:1] in ('=', '+', '-', '@', '\t', '\r'):
        return "'" + value
    return value


def export(db, lock, studies, study, kind):
    """Returns (file name, CSV text). kind: 'participants' or 'posts'."""
    rows = _rows(db, lock, study)
    if kind == 'posts':
        bank = {p['id']: p for p in studies.bank.list()}
        table = [{'participant_code': code, 'study': r.get('study', ''), 'group': grp, 'position': n + 1, 'post_id': e['post'],
                  'account': bank.get(e['post'], {}).get('handle', ''), 'topic': bank.get(e['post'], {}).get('topic', ''),
                  'kind': bank.get(e['post'], {}).get('kind', ''), 'campaign': int(bool(e['campaign'])), 'seen': int(bool(e['seen'])),
                  'dwell_ms': e['dwell_ms'], 'liked': int(bool(e['liked'])), 'comment_taps': e['comment_taps'],
                  'written_by': bank.get(e['post'], {}).get('written_by', ''),
                  'link': bank.get(e['post'], {}).get('link', ''), 'link_taps': export_results.taps(e)}
                 for code, grp, r in rows for n, e in enumerate(r.get('feed_events', []))]
        name = 'mirror-posts.csv'
    else:
        table = [export_results.row_of(code, grp, json.dumps(r)) for code, grp, r in rows]
        name = 'mirror-participants.csv'
    out = io.StringIO()
    if table:
        writer = csv.DictWriter(out, fieldnames=list(table[0].keys()))
        writer.writeheader()
        writer.writerows({k: _safe(v) for k, v in row.items()} for row in table)
    return name, out.getvalue()


def delete(db, lock, code):
    """Withdrawal: removes the session with this participant code. Returns True if there was one."""
    with lock:
        return db.execute('DELETE FROM results WHERE code=?', (str(code or '').strip().upper(),)).rowcount > 0
