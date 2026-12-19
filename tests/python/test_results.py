"""Unit tests for the group totals, the CSV files and withdrawal."""
import csv
import io
import json
import threading
import unittest

from helpers import memory_db

import export_results
import results


def event(**changes):
    data = {'post': 'p1', 'seen': True, 'campaign': False, 'dwell_ms': 2000, 'liked': False, 'comment_taps': 0}
    data.update(changes)
    return data


def session(**changes):
    data = {'feed_events': [], 'before': {}, 'after': {}, 'consent': {}}
    data.update(changes)
    return data


class SmallHelpers(unittest.TestCase):
    def test_mean_ignores_missing_values(self):
        self.assertEqual(results._mean([2, None, 'x', 3]), 2.5)
        self.assertIsNone(results._mean([None]))

    def test_change_needs_both_answers(self):
        self.assertEqual(results.change_one({'before': {'t1': 3}, 'after': {'t1': 5}}, 't1'), 2)
        self.assertIsNone(results.change_one({'before': {'t1': 3}}, 't1'))

    def test_text_that_looks_like_a_formula_is_defused(self):
        for risky in ('=1+1', '+49', '-2', '@name'):
            with self.subTest(risky=risky):
                self.assertEqual(results._safe(risky), "'" + risky)
        self.assertEqual(results._safe('plain'), 'plain')
        self.assertEqual(results._safe(-2), -2)

    def test_events_without_link_taps_count_as_zero(self):
        self.assertEqual(export_results.taps(event()), 0)
        self.assertEqual(export_results.taps(event(link_taps=3)), 3)


class GroupTotals(unittest.TestCase):
    def test_averages_per_person(self):
        first = session(feed_events=[event(campaign=True, dwell_ms=4000, liked=True, link_taps=2), event(seen=False)],
                        before={'t1': 3}, after={'t1': 5}, consent={'donation': True})
        second = session(feed_events=[event(campaign=True, dwell_ms=2000)], before={'t1': 4}, after={'t1': 4})
        totals = results._group('Campaign', [first, second], 3)
        self.assertEqual((totals['assigned'], totals['sessions'], totals['finished']), (3, 2, 2))
        self.assertEqual(totals['seconds_campaign'], 3.0)
        self.assertEqual(totals['liked_campaign'], 50)
        self.assertEqual(totals['target'], {'before': 3.5, 'after': 4.5, 'change': 1.0})
        self.assertEqual((totals['link_people'], totals['link_taps'], totals['donated']), (1, 2, 1))

    def test_stopped_sessions_are_not_used_for_opinion_change(self):
        stopped = session(stopped_early=True, before={'t1': 1}, after={'t1': 7})
        totals = results._group('Campaign', [stopped], 1)
        self.assertEqual((totals['stopped'], totals['target']['change']), (1, None))

    def test_empty_group(self):
        totals = results._group('Control', [], 0)
        self.assertEqual(totals['sessions'], 0)
        self.assertIsNone(totals['posts_seen'])


class StoredSessions(unittest.TestCase):
    def setUp(self):
        self.db = memory_db()
        self.lock = threading.Lock()
        self.db.execute('CREATE TABLE results (code TEXT PRIMARY KEY, grp TEXT, created REAL, json TEXT)')

        class NoStudies:
            class bank:
                @staticmethod
                def list():
                    return [{'id': 'p1', 'handle': '=cmd', 'topic': 'food', 'kind': 'photo'}]

        self.studies = NoStudies()

    def tearDown(self):
        self.db.close()

    def store(self, code, record, group='Control'):
        self.db.execute('INSERT INTO results VALUES(?,?,?,?)', (code, group, 1.0, json.dumps(record)))

    def read_csv(self, kind):
        name, text = results.export(self.db, self.lock, self.studies, '', kind)
        return name, list(csv.DictReader(io.StringIO(text)))

    def test_one_row_per_participant(self):
        self.store('ABCDEFGH', session(feed_events=[event()]))
        name, rows = self.read_csv('participants')
        self.assertEqual(name, 'mirror-participants.csv')
        self.assertEqual((rows[0]['participant_code'], rows[0]['posts_seen']), ('ABCDEFGH', '1'))

    def test_one_row_per_post_with_safe_text(self):
        self.store('ABCDEFGH', session(feed_events=[event(), event(seen=False)]))
        name, rows = self.read_csv('posts')
        self.assertEqual(name, 'mirror-posts.csv')
        self.assertEqual([row['position'] for row in rows], ['1', '2'])
        self.assertEqual(rows[0]['account'], "'=cmd")

    def test_sessions_can_be_filtered_by_study(self):
        self.store('AAAAAAAA', session(study='s1'))
        self.store('BBBBBBBB', session())
        self.assertEqual(len(results._rows(self.db, self.lock, 's1')), 1)
        self.assertEqual(len(results._rows(self.db, self.lock, 'none')), 1)
        self.assertEqual(len(results._rows(self.db, self.lock, '')), 2)

    def test_withdrawal_deletes_the_session(self):
        self.store('ABCDEFGH', session())
        self.assertTrue(results.delete(self.db, self.lock, ' abcdefgh '))
        self.assertFalse(results.delete(self.db, self.lock, 'ABCDEFGH'))


if __name__ == '__main__':
    unittest.main()
