"""Unit tests for the post bank: what is accepted as a post, a link, a picture or a video."""
import unittest
from unittest import mock

from helpers import JPEG, MP4, BankTestCase, postbank


class TextAndNames(unittest.TestCase):
    def test_control_characters_and_outer_spaces_are_removed(self):
        self.assertEqual(postbank.clean_text('  hi\x00 there\x07  ', 20), 'hi there')

    def test_too_long_text_is_refused(self):
        with self.assertRaises(postbank.Invalid):
            postbank.clean_text('abcdef', 5)

    def test_account_name_is_lowercased_without_at_sign(self):
        self.assertEqual(postbank.clean_handle(' @Mia.Cooks '), 'mia.cooks')

    def test_account_name_with_spaces_or_one_letter_is_refused(self):
        for bad in ('two words', 'x', 'name!', ''):
            with self.subTest(bad=bad), self.assertRaises(postbank.Invalid):
                postbank.clean_handle(bad)


class Links(unittest.TestCase):
    def test_no_link_stays_empty(self):
        self.assertEqual(postbank.clean_link(''), '')
        self.assertEqual(postbank.clean_link(None), '')

    def test_https_is_added_when_missing(self):
        self.assertEqual(postbank.clean_link('t.me/yourchannel'), 'https://t.me/yourchannel')

    def test_web_addresses_are_kept(self):
        self.assertEqual(postbank.clean_link('http://example.org/a?b=1'), 'http://example.org/a?b=1')

    def test_unsafe_or_broken_links_are_refused(self):
        for bad in ('javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'ftp://example.org',
                    'https://user@example.org', 'https://no-dot', 'https://exa mple.org'):
            with self.subTest(bad=bad), self.assertRaises(postbank.Invalid):
                postbank.clean_link(bad)


class SavingPosts(BankTestCase):
    def test_saved_post_can_be_read_back(self):
        pid = self.add_post(likes='12')
        post = self.bank.get(pid)
        self.assertEqual((post['handle'], post['likes'], post['collection']), ('test.user', 12, 'everyday'))

    def test_changing_a_post_keeps_its_id(self):
        pid = self.add_post()
        self.assertEqual(self.add_post(id=pid, caption='New words'), pid)
        self.assertEqual(self.bank.get(pid)['caption'], 'New words')

    def test_wrong_values_are_refused(self):
        wrong = [{'topic': 'unknown'}, {'kind': 'audio'}, {'likes': -1}, {'likes': 'many'}, {'caption': ''},
                 {'comments': [{'handle': 'ab', 'text': 'x'}] * 21}, {'tricks': ['a'] * 7},
                 {'image': '0123456789abcdef'}, {'video': '0123456789abcdef'}, {'id': '0123456789abcdef'}]
        for changes in wrong:
            with self.subTest(changes=changes), self.assertRaises(postbank.Invalid):
                self.add_post(**changes)

    def test_empty_comments_are_dropped(self):
        pid = self.add_post(comments=[{'handle': 'ana', 'text': '  '}, {'handle': 'Omar', 'text': 'Nice'}])
        self.assertEqual(self.bank.get(pid)['comments'], [{'handle': 'omar', 'text': 'Nice'}])

    def test_link_text_is_only_kept_with_a_link(self):
        pid = self.add_post(link_text='Join')
        self.assertEqual(self.bank.get(pid)['link_text'], '')

    def test_deleting_twice_is_refused(self):
        pid = self.add_post()
        self.bank.delete(pid)
        self.assertIsNone(self.bank.get(pid))
        with self.assertRaises(postbank.Invalid):
            self.bank.delete(pid)


class PicturesAndVideos(BankTestCase):
    def test_only_jpeg_pictures_are_stored(self):
        for bad in ('data:image/png;base64,iVBORw0K', 'data:image/jpeg;base64,!!!', 'data:image/jpeg;base64,aGVsbG8=', None):
            with self.subTest(bad=bad), self.assertRaises(postbank.Invalid):
                self.bank.add_image(bad)

    def test_picture_is_removed_with_its_last_post(self):
        image = self.bank.add_image(JPEG)
        first, second = self.add_post(image=image), self.add_post(image=image)
        self.bank.delete(first)
        self.assertIsNotNone(self.bank.image_bytes(image))
        self.bank.delete(second)
        self.assertIsNone(self.bank.image_bytes(image))

    def test_only_mp4_videos_are_stored(self):
        with self.assertRaises(postbank.Invalid):
            self.bank.add_video(b'this is not a video')

    def test_too_large_video_is_refused(self):
        with mock.patch.object(postbank, 'MAX_VIDEO_BYTES', 10), self.assertRaises(postbank.Invalid):
            self.bank.add_video(MP4)

    def test_same_video_is_stored_once(self):
        self.assertEqual(self.bank.add_video(MP4), self.bank.add_video(MP4))

    def test_a_post_with_a_video_is_a_video_post(self):
        pid = self.add_post(video=self.bank.add_video(MP4), kind='photo')
        self.assertEqual(self.bank.get(pid)['kind'], 'video')

    def test_video_path_cannot_leave_the_media_folder(self):
        self.assertIsNone(self.bank.video_path('../../etc/passwd'))


if __name__ == '__main__':
    unittest.main()
