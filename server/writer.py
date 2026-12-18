"""The AI post writer: asks a language model for invented posts and cleans what comes back.

It talks to any server with the OpenAI-style interface. By default that is Ollama on this computer, so nothing
leaves the machine. Set MIRROR_AI_URL and MIRROR_AI_MODEL to use another one (for example on the GPU server).
Only the researcher's own instructions are sent to the model, never anything about participants.
The model's answer is treated as untrusted text: account names are rewritten to the allowed form, links are
removed, lengths are cut, and repeated captions are dropped. A researcher reads the drafts before adding them.
"""
import json
import os
import random
import re
import urllib.error
import urllib.request

import postbank

URL = os.environ.get('MIRROR_AI_URL', 'http://127.0.0.1:11434/v1').rstrip('/')
DEFAULT_MODEL = os.environ.get('MIRROR_AI_MODEL', 'gemma2:9b')
LANGUAGES = {'en': 'English', 'de': 'German', 'ur': 'Urdu, written in Urdu script'}
AT_ONCE = 5                  # posts per question to the model; more makes them repeat each other
LINK_RE = re.compile(r'(https?://|www\.|t\.me/|discord\.gg/)\S+', re.IGNORECASE)
NOT_RUNNING = 'The AI is not running. Close Mirror and start it again with "Start Mirror".'


def _ask(path, body=None, timeout=240):
    request = urllib.request.Request(URL + path, data=json.dumps(body).encode('utf-8') if body else None,
                                     headers={'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode('utf-8'))
    except urllib.error.HTTPError:
        raise postbank.Invalid('The AI refused the request. Is the model installed?')
    except (OSError, ValueError):
        raise postbank.Invalid(NOT_RUNNING)


def models():
    """Names of the installed models, the default one first; empty if the AI is not running."""
    try:
        names = [str(m['id']) for m in _ask('/models', timeout=5).get('data') or []]
    except (postbank.Invalid, KeyError, TypeError):
        return []
    return sorted(names, key=lambda n: (n != DEFAULT_MODEL, n))


def _text(value, limit):
    text = re.sub(r'[\x00-\x08\x0b-\x1f\x7f]', '', str(value or ''))
    return ' '.join(LINK_RE.sub('', text).split())[:limit].strip()


def _handle(value):
    handle = re.sub(r'[^a-z0-9._]', '', str(value or '').lower().replace(' ', '.').replace('-', '.'))[:30].strip('.')
    return handle if len(handle) >= 2 else 'user.%d' % random.randint(1000, 9999)


def key(caption):
    """Two captions that differ only in case, spaces or punctuation count as the same."""
    return re.sub(r'[\W_]+', '', caption.casefold())


def _parse(answer):
    try:
        found = json.loads(answer[answer.index('{'):answer.rindex('}') + 1])['posts']
        return [p for p in found if isinstance(p, dict)]
    except (ValueError, KeyError, TypeError):
        return []


def _prompt(topic, about, language, count, recent):
    lines = [
        'You write posts for an invented social media app used in a university research study.',
        'Write %d different posts by invented ordinary people.' % count,
        'Topic: %s.' % topic,
    ]
    if about:
        lines.append('The posts should be about: %s' % about)
    lines += [
        'Write the captions and comments in %s.' % LANGUAGES[language],
        'Rules: no real people, companies, brands, political parties or real news events. No links.',
        'Each caption is one or two short sentences. Vary the style: some ask a question, some do not; some use an emoji, most do not.',
        'Each account name uses small English letters, numbers, dots or underscores.',
        'Give each post 0 to 3 short comments from other invented accounts.',
    ]
    if recent:
        lines.append('Do not repeat these captions: %s' % json.dumps(recent, ensure_ascii=False))
    lines.append('Answer only with JSON in this form: {"posts": [{"account": "...", "caption": "...", "comments": [{"account": "...", "text": "..."}]}]}')
    return '\n'.join(lines)


def write(topic, about, language, count, model, collection='everyday', taken=()):
    """Returns up to `count` draft posts (not saved). `taken` holds captions that already exist."""
    if topic not in postbank.TOPICS:
        raise postbank.Invalid('Please choose a topic.')
    if language not in LANGUAGES:
        raise postbank.Invalid('Unknown language.')
    if collection not in postbank.COLLECTIONS:
        raise postbank.Invalid('Unknown post type.')
    about = _text(about, 300)
    installed = models()
    if not installed:
        raise postbank.Invalid(NOT_RUNNING)
    if model not in installed:
        raise postbank.Invalid('This model is not installed.')
    seen = {key(c) for c in taken}
    drafts = []
    for _ in range(count // AT_ONCE + 3):           # a few extra rounds in case some answers are unusable
        if len(drafts) >= count:
            break
        recent = [d['caption'] for d in drafts[-8:]]
        answer = _ask('/chat/completions', {
            'model': model, 'temperature': 0.9, 'seed': random.randint(1, 2 ** 31), 'response_format': {'type': 'json_object'},
            'messages': [{'role': 'user', 'content': _prompt(topic, about, language, min(AT_ONCE, count - len(drafts)), recent)}]})
        try:
            content = answer['choices'][0]['message']['content']
        except (KeyError, IndexError, TypeError):
            content = ''
        for post in _parse(content or ''):
            caption = _text(post.get('caption'), 500)
            if not key(caption) or key(caption) in seen or len(drafts) >= count:
                continue
            seen.add(key(caption))
            comments = post.get('comments') if isinstance(post.get('comments'), list) else []
            comments = [{'handle': _handle(c.get('account')), 'text': _text(c.get('text'), 200)} for c in comments[:3] if isinstance(c, dict)]
            drafts.append({'handle': _handle(post.get('account')), 'caption': caption, 'headline': '', 'topic': topic, 'kind': 'photo',
                           'collection': collection, 'likes': random.randint(40, 6000), 'comments': [c for c in comments if c['text']],
                           'image': '', 'ai_made': False, 'written_by': model})
    if not drafts:
        raise postbank.Invalid('The AI gave no usable posts. Try again, or describe the posts differently.')
    return drafts
