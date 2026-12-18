# Feed Lens + Mirror Feed

A student research project (MS Data Science, University of Mannheim) about social media feeds:
what people see, how AI-made content fits in, and what moves people from one place to another.

## Parts

| Folder | What it is |
|---|---|
| `extension/dashboard`, `extension/content` | **Feed Lens**, a Chrome extension that shows you how you react to videos on Instagram |
| `extension/detector`, `detector/` | An on-device judge for AI-made videos, and the Python scripts that test and train it |
| `extension/mirror` | **Mirror Feed**, the feed that study participants see: photo feed or short videos |
| `server/` | The study server and the researcher pages (posts, study design, preview, results) |
| `android/` | An Android wrapper with an offline demo |
| `video_test/` | A test run for an open video-generation model on a GPU |
| `notes/` | Research notes |

## Run the study tool

Needs Python 3 only (standard library).

```bash
MIRROR_DEV=1 python3 server/server.py
```

- Researcher page: <http://localhost:8080/researcher/> (the key is created in `server/data/researcher.key`)
- Participant page: <http://localhost:8080/?dev=1> (practice mode: the login code fills itself in)

`MIRROR_DEV=1` is for your own computer only. See [server/README.md](server/README.md) for the settings and
[HOW_TO_USE.md](HOW_TO_USE.md) for a step-by-step guide.

## Install the extension

Chrome: `chrome://extensions`, switch on **Developer mode**, **Load unpacked**, choose the `extension` folder.
The detector needs its model file, which is too large for git. Build it with `detector/export_model.py`
(packages in `detector/requirements.txt`).

## Tests

```bash
python3 server/test_server.py
```

It starts the server in a temporary folder and checks the participant path, the researcher pages' API,
the AI writer (with a stand-in model) and video upload and playback.

## How the work is organised

Each topic has its own branch (`feature/...`, `research/...`, `docs/...`), merged into `main` with a merge commit.
Git was set up on 18 December 2026. The work from before that day was added from local backup copies, one state
after the other; those commit messages name the backup. Their commit dates are the day of the import.

## Not in this repository

Participant data and keys, video datasets, model files, built apps, the signing key and private documents.

## Status and limits

- A research prototype. No real participants until the ethics approval.
- The short-video layout has been tried with test videos only, not with AI-generated ones.
- The video-model test has not been run on a GPU yet. There are no voices yet.
- The Android demo does not include videos.
