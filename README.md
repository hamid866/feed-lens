# Feed Lens + Mirror Feed

**A simulated social media feed for research: see what people do in a feed, and compare what happens when the feed changes.**

A project by Hamid Ahmad, MS Data Science, University of Mannheim.

<table>
  <tr>
    <td align="center" width="33%"><img src="screenshots/feed-photo.jpg" width="240" alt="Photo feed with stories and a post"></td>
    <td align="center" width="33%"><img src="screenshots/feed-short-knitting.jpg" width="240" alt="Short video of a ball of yarn filling the phone screen"></td>
    <td align="center" width="33%"><img src="screenshots/feed-short-kitten.jpg" width="240" alt="Short video of a drawn cat with a red like button"></td>
  </tr>
  <tr>
    <td align="center"><b>Photo feed</b></td>
    <td align="center"><b>Short videos</b></td>
    <td align="center"><b>Likes and comments</b></td>
  </tr>
</table>

<sub>All accounts and posts are invented. The videos in the pictures are simple drawn animations made for this page, not AI videos.</sub>

## What it does

- **Participants** use a feed on their phone: a photo feed or short videos. They can like, open comments and tap links.
- **The researcher** writes posts, adds pictures or videos, and decides which group sees which extra posts.
- **The app measures** what was on the screen and for how long, plus likes, comment taps and link taps.
- **Feed Lens**, a Chrome extension, shows people how AI videos appear in their own Instagram feed.

## How it works

```mermaid
flowchart LR
    R[Researcher] -->|writes posts,<br>designs groups| S[(Study server)]
    S -->|posts for one group| P[Participant's phone]
    P -->|builds the feed<br>from chosen topics| P
    P -->|anonymous results| S
    S -->|compare groups,<br>download CSV| R
```

## The researcher pages

### 1. Posts
Write posts yourself or let a local AI model draft them. You check every draft before it is added.

![Posts screen with four example posts](screenshots/posts.jpg)

### 2. Study
Choose the look (photo feed or short videos), the groups, and where each extra post appears.

![Study screen with two groups](screenshots/study.jpg)

### 3. Preview
See the feed of one group as a participant would. Only the researcher sees which posts were added.

![Preview screen with a phone showing an added post](screenshots/preview.jpg)

### 4. Results
Compare the groups and download the data as CSV.

![Results table comparing two groups](screenshots/results.jpg)

<sub>The numbers in this picture are made-up test data, not results of a study.</sub>

## Feed Lens, the extension

![Feed Lens dashboard showing demo data](screenshots/dashboard.jpg)

<sub>Demo data. The AI-video detector runs inside the browser and can be wrong.</sub>

## Quick start

The study server needs Python 3 and nothing else.

```bash
git clone https://github.com/hamid866/feed-lens.git
cd feed-lens
MIRROR_DEV=1 python3 server/server.py
```

| Page | Address |
|---|---|
| Researcher | <http://localhost:8080/researcher/> (the key is in `server/data/researcher.key`) |
| Participant | <http://localhost:8080/?dev=1> |

`MIRROR_DEV=1` is for your own computer only: it fills in the login code.

- **Write with AI** needs [Ollama](https://ollama.com) running with a model, for example `gemma2:9b`.
- **The extension:** in Chrome open `chrome://extensions`, switch on *Developer mode*, choose *Load unpacked* and pick the `extension` folder. The detector model is too large for git; build it with `detector/export_model.py`.

More detail: [step-by-step guide](HOW_TO_USE.md) and [server settings](server/README.md).

## Project layout

| Folder | What is inside |
|---|---|
| `server/` | Study server and researcher pages |
| `extension/mirror/` | The participant app (photo feed and short videos) |
| `extension/dashboard/`, `extension/content/` | Feed Lens |
| `extension/detector/`, `detector/` | AI-video detector, with its training and test scripts |
| `android/` | Android wrapper with an offline demo |
| `video_test/`, `notes/` | Preparing to generate videos with an open model |
| `tests/` | Unit tests |

## Tests

[![Tests](https://github.com/hamid866/feed-lens/actions/workflows/tests.yml/badge.svg)](https://github.com/hamid866/feed-lens/actions/workflows/tests.yml)

| What is tested | Command |
|---|---|
| Unit tests: posts and links, study design and group balance, results and CSV files, the AI writer | `python3 -m unittest discover -s tests/python` |
| Unit tests: the feed builder (needs Node) | `node --test tests/js/*.test.js` |
| Server checks: the whole path of a participant and the researcher, in a temporary folder | `python3 server/test_server.py` |

GitHub runs all of them by itself for every pull request and after every merge into `main` ([workflow](.github/workflows/tests.yml)). No language model is needed: the tests stand in for it.

## How the work is organised

Each topic has its own branch (`feature/...`, `fix/...`, `docs/...`) that is merged into `main`.
Git was set up on 18 December 2026. Earlier work was added from local backup copies, one state after the other; those commit messages name the backup.

## Privacy and ethics

- Results are stored under a random code. Email addresses and IP addresses are not written to the database or the log.
- Participant data, keys and private documents are not in this repository.
- This is a research prototype. No real participants take part before the ethics approval.

## Status

- [x] Photo feed, researcher pages and results
- [x] Links on posts and an optional 30-minute timer
- [x] AI-drafted posts and 17 interest topics
- [x] Short-video feed (tried with drawn test videos)
- [ ] AI-generated videos and voices
- [ ] Testing on real phones
