"""Unit tests for the AI post writer. No language model is needed: its answers are written here."""
import json
import unittest
from unittest import mock

from helpers import postbank

import writer


def answer(*posts):
    return {'choices': [{'message': {'content': 'Here you are: ' + json.dumps({'posts': list(posts)})}}]}


class Cleaning(unittest.TestCase):
    def test_links_are_removed_from_text(self):
        self.assertEqual(writer._text('Look https://bad.example/x and t.me/abc now', 100), 'Look and now')

    def test_account_names_are_made_valid(self):
        self.assertEqual(writer._handle('Kitty Lover!!'), 'kitty.lover')
        self.assertRegex(writer._handle('?'), r'^user\.\d{4}$')

    def test_captions_that_differ_only_in_punctuation_are_the_same(self):
        self.assertEqual(writer.key('Nap time, again!'), writer.key('nap time again'))

    def test_broken_answers_give_no_posts(self):
        for broken in ('', 'no json', '{"other": 1}', '{"posts": 5}'):
            with self.subTest(broken=broken):
                self.assertEqual(writer._parse(broken), [])


class Writing(unittest.TestCase):
    def write(self, reply, **changes):
        options = {'topic': 'kittens', 'about': '', 'language': 'en', 'count': 2, 'model': 'fake'}
        options.update(changes)
        with mock.patch.object(writer, 'models', return_value=['fake']), mock.patch.object(writer, '_ask', return_value=reply):
            return writer.write(**options)

    def test_drafts_are_cleaned_and_repeats_dropped(self):
        drafts = self.write(answer(
            {'account': 'A B', 'caption': 'Found the yarn. www.bad.example', 'comments': [{'account': 'c d', 'text': 'cute'}]},
            {'account': 'second', 'caption': 'found the yarn', 'comments': 'nonsense'},
            {'account': 'third', 'caption': 'Nap time.'}))
        self.assertEqual([d['caption'] for d in drafts], ['Found the yarn.', 'Nap time.'])
        self.assertEqual(drafts[0]['comments'], [{'handle': 'c.d', 'text': 'cute'}])
        self.assertEqual(drafts[0]['written_by'], 'fake')

    def test_captions_that_already_exist_are_not_repeated(self):
        drafts = self.write(answer({'account': 'ab', 'caption': 'Old one'}, {'account': 'cd', 'caption': 'New one'}),
                            taken=['old one!'])
        self.assertEqual([d['caption'] for d in drafts], ['New one'])

    def test_unusable_answers_end_with_a_message(self):
        with self.assertRaises(postbank.Invalid):
            self.write({'choices': []})

    def test_wrong_choices_are_refused(self):
        for changes in ({'topic': 'unknown'}, {'language': 'xx'}, {'collection': 'other'}, {'model': 'missing'}):
            with self.subTest(changes=changes), self.assertRaises(postbank.Invalid):
                self.write(answer(), **changes)


if __name__ == '__main__':
    unittest.main()
