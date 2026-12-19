"""Unit tests for study design, publishing and the balanced group assignment."""
import unittest
from collections import Counter

from helpers import BankTestCase, postbank

import studies


def design(**changes):
    data = {'name': 'Pilot', 'feed_length': 10, 'mode': 'interests',
            'groups': [{'name': 'Control', 'items': []}, {'name': 'Campaign', 'items': []}]}
    data.update(changes)
    return data


def group(items, name='Campaign'):
    return [{'name': name, 'items': items}]


class CheckingADesign(unittest.TestCase):
    posts = {'a': {}, 'b': {}}

    def refused(self, **changes):
        with self.assertRaises(postbank.Invalid):
            studies.validate(design(**changes), self.posts)

    def test_timer_is_on_and_look_is_the_photo_feed_by_default(self):
        clean = studies.validate(design(), self.posts)
        self.assertTrue(clean['timer'])
        self.assertEqual(clean['layout'], 'instagram')

    def test_timer_and_short_video_look_can_be_chosen(self):
        clean = studies.validate(design(timer=False, layout='tiktok'), self.posts)
        self.assertEqual((clean['timer'], clean['layout']), (False, 'tiktok'))

    def test_injected_posts_are_sorted_by_position(self):
        clean = studies.validate(design(groups=group([{'post': 'b', 'position': 7}, {'post': 'a', 'position': '2'}])), self.posts)
        self.assertEqual([i['post'] for i in clean['groups'][0]['items']], ['a', 'b'])

    def test_name_length_and_mode_are_required(self):
        self.refused(name=' ')
        self.refused(feed_length=4)
        self.refused(feed_length=201)
        self.refused(feed_length='long')
        self.refused(mode='secret')

    def test_groups_need_their_own_names(self):
        self.refused(groups=[])
        self.refused(groups=[{'name': 'A'}, {'name': 'a'}])

    def test_wrong_injected_posts_are_refused(self):
        self.refused(groups=group([{'post': 'missing', 'position': 1}]))
        self.refused(groups=group([{'post': 'a', 'position': 11}]))
        self.refused(groups=group([{'post': 'a', 'position': 1}, {'post': 'b', 'position': 1}]))
        self.refused(groups=group([{'post': 'a', 'position': 1}, {'post': 'a', 'position': 2}]))
        self.refused(groups=group([{'post': 'a', 'position': 1, 'label': 'made up'}]))


class RunningAStudy(BankTestCase):
    def setUp(self):
        super().setUp()
        self.studies = studies.Studies(self.db, self.lock, self.bank)
        self.campaign = self.add_post(collection='campaign', caption='Injected')
        self.sid = self.studies.save(design(groups=[{'name': 'Control', 'items': []},
                                                    {'name': 'Campaign', 'items': [{'post': self.campaign, 'position': 3}]}]))

    def test_nobody_is_assigned_while_nothing_is_published(self):
        self.assertIsNone(self.studies.assign('someone'))

    def test_only_one_study_is_published(self):
        other = self.studies.save(design(name='Other'))
        self.studies.publish(self.sid, True)
        self.studies.publish(other, True)
        self.assertEqual([s['id'] for s in self.studies.list() if s['published']], [other])

    def test_published_study_cannot_be_changed_or_deleted(self):
        self.studies.publish(self.sid, True)
        with self.assertRaises(postbank.Invalid):
            self.studies.save(design(id=self.sid, name='Changed'))
        with self.assertRaises(postbank.Invalid):
            self.studies.delete(self.sid)

    def test_study_with_participants_stays_as_it_is(self):
        self.studies.publish(self.sid, True)
        self.studies.assign('someone')
        self.studies.publish(self.sid, False)
        with self.assertRaises(postbank.Invalid):
            self.studies.save(design(id=self.sid, name='Changed'))

    def test_every_block_of_four_is_balanced(self):
        self.studies.publish(self.sid, True)
        groups = [self.studies.assign('token%d' % n)[1] for n in range(12)]
        for start in (0, 4, 8):
            with self.subTest(block=start // 4):
                self.assertEqual(Counter(groups[start:start + 4]), {'Control': 2, 'Campaign': 2})

    def test_same_person_always_gets_the_same_group(self):
        self.studies.publish(self.sid, True)
        first = self.studies.assign('someone')[1]
        self.assertEqual({self.studies.assign('someone')[1] for _ in range(5)}, {first})
        self.assertEqual(self.studies.get(self.sid)['participants'], 1)

    def test_a_group_only_receives_its_own_campaign_posts(self):
        study = self.studies.get(self.sid)
        ids = lambda name: {p['id'] for p in self.studies.design(study, name)['posts'] if p['collection'] == 'campaign'}
        self.assertEqual(ids('Control'), set())
        self.assertEqual(ids('Campaign'), {self.campaign})

    def test_posts_of_a_published_study_are_locked(self):
        self.assertFalse(self.studies.post_locked(self.campaign, ['campaign']))
        self.studies.publish(self.sid, True)
        self.assertTrue(self.studies.post_locked(self.campaign, ['campaign']))
        self.assertIn('Pilot', self.studies.using(self.campaign))


if __name__ == '__main__':
    unittest.main()
