# Mirror Feed study server

One file, Python standard library only (`server.py`). It serves the Mirror pages and runs the study:

1. checks a university email address and sends a one-time code (the email is then forgotten),
2. gives the participant a random session token (not linked to the email),
3. draws the group in blocks of four (2 control, 2 influence),
4. stores each finished session under the random participant code only,
5. closes registration at 60 complete sessions.

No email addresses and no IP addresses go into the log or the database. Codes and rate counters live in memory for at most 15 minutes.

## Try it on this computer

    cd server
    python3 test_server.py            # the automatic checks
    MIRROR_DEV=1 python3 server.py    # then open http://127.0.0.1:8080/?dev=1

With `MIRROR_DEV=1` the code is also filled in for you and printed in the terminal. Never set it on the real server.

## Settings (environment variables)

| Name | Meaning | Default |
|---|---|---|
| `MIRROR_HOST`, `MIRROR_PORT` | where it listens | 127.0.0.1, 8080 |
| `MIRROR_DATA` | folder for the database and the secret key | `./data` |
| `MIRROR_MAX_COMPLETE` | registration closes at this many complete sessions | 60 |
| `MIRROR_ALLOWED_DOMAINS` | accepted email domains | students.uni-mannheim.de, uni-mannheim.de |
| `MIRROR_SMTP_HOST`, `_PORT`, `_USER`, `_PASS`, `_FROM` | the university mail server that sends the codes | not set: codes are only printed |

## Researcher page (post bank)

Open `http://127.0.0.1:8080/researcher/` while the server runs. The key is in `data/researcher.key` (made on first start; keep it private). `python3 set_key.py` replaces it with your own password. "Remember me on this computer" keeps it in that browser until you press "Close researcher page".
Create, change and delete the invented posts of the feed: account name, caption, headline, topic, picture, comments, likes, collection (everyday or campaign).
The bank starts with 36 everyday and 8 campaign posts (`postbank.py`). Pictures are redrawn in the browser (max 1080 px, no camera details) and kept in `data/media/`.
**Study screen:** groups (1 to 6), posts injected at chosen positions with an optional label (Made with AI, Disputed, Sponsored), feed length, and the recommender setting (interests, popular, random; `studies.py`). "Check the feed order" shows what a group would get. Only one study can be published, and a published study is locked. A post used in a study cannot be deleted. The first start adds an example study (control group, and a group with the 8 campaign posts), unpublished.
**The app uses the published study:** the server puts each participant into a group of that study (balanced blocks; two groups = blocks of four) and sends only that group's design. The feed is put together on the participant's device (`extension/mirror/feedbuild.js`, also used by the preview). Results carry the study id. A study with participants is locked (use "Copy study"); posts are locked while a study is published. Without a published study the app behaves as before.
The questions and the debriefing text are still written for the Valdria study.
**Results screen:** group totals (refreshes every 10 s), two CSV downloads (per participant, per post), and deleting one session by participant code (`results.py`).
**Before the real study:** start with an empty data folder (`MIRROR_DATA`), so no test sessions are counted, then recreate posts and study there. The Android app (v0.2.0) asks for the server address at start, or shows an offline demo built from the bank (`android/make_demo.py`). For a study build: `SERVER_URL=https://... android/build_apk.sh`. iPhone uses the web page in Safari (no native app: Xcode and an Apple developer account would be needed).
**Preview screen:** the feed of one group on a phone (stories, pictures, likes, comments, labels), with a mark on injected posts that only the researcher sees (`preview.js`, `feedview.js`, `feedview.css`).

## For the real study

- Put it behind HTTPS (for example nginx or the university's proxy). The server itself speaks plain HTTP on purpose.
- Use the university mail server for the codes (`MIRROR_SMTP_*`), so no outside email service is involved. The ethics application says this.
- Keep `MIRROR_DATA` on an encrypted disk with access only for Hamid and Marc.

## After the study

    python3 export_results.py results.csv       # one row per participant, for the analysis
    python3 delete_participant.py ABCD2345      # removes one session when a participant asks (they quote their code)

Withdrawal is possible until 14 days after the session, as the information sheet says.
