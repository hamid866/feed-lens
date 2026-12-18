# Mirror Feed study server

One file, Python standard library only (`server.py`). It serves the Mirror pages and runs the study:

1. checks a university email address and sends a one-time code (the email is then forgotten),
2. gives the participant a random session token (not linked to the email),
3. draws the group in blocks of four (2 control, 2 influence),
4. stores each finished session under the random participant code only,
5. closes registration at 60 complete sessions.

No email addresses and no IP addresses go into the log or the database. Codes and rate counters live in memory for at most 15 minutes.

## Try it on this computer

    cd /Users/mc/feed-lens/server
    python3 test_server.py            # 24 automatic checks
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

## For the real study

- Put it behind HTTPS (for example nginx or the university's proxy). The server itself speaks plain HTTP on purpose.
- Use the university mail server for the codes (`MIRROR_SMTP_*`), so no outside email service is involved. The ethics application says this.
- Keep `MIRROR_DATA` on an encrypted disk with access only for Hamid and Marc.

## After the study

    python3 export_results.py results.csv       # one row per participant, for the analysis
    python3 delete_participant.py ABCD2345      # removes one session when a participant asks (they quote their code)

Withdrawal is possible until 14 days after the session, as the information sheet says.
