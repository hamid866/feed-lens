# Feed Lens + Mirror Feed

One tool, one folder (`extension/`).

- **Feed Lens dashboard** (`extension/dashboard`): records how you react to AI and normal videos on Instagram.
- **Mirror Feed** (`extension/mirror`): donate your data and try a pretend feed. The **Open Mirror Feed** button in the dashboard opens the study server's page (the server must be running).
- **Detector** (`detector/`): Python scripts that test and train the AI judge.

## See it in the browser (demo data)

Step 1, go to the folder:

    cd /Users/mc/feed-lens/extension

Step 2, start the server:

    python3 -m http.server 5180

Step 3, open `http://localhost:5180/dashboard/` and click **Skip to the dashboard with demo data**.
Click **Open Mirror Feed** to open the study page in a new tab (address: `PARTICIPANT_URL` in `extension/dashboard/views.js`).

If the port is busy, use another number, for example `5181`.

## Mirror Feed as an app (installable on Android and iPhone)

Mirror is a Progressive Web App: icon, full-screen, works like an app. It needs a secure address (https) on a phone; `localhost` also counts.
- Android Chrome: open the address, menu, **Install app** (or tap **Install** on the first screen).
- iPhone Safari: **Share**, **Add to Home Screen**.
Files: `extension/mirror/manifest.webmanifest`, `sw.js`, `icons/`. Check the install on a phone through the study server behind https (see `server/README.md`).

## Mirror Feed study flow (test version)

Information, consent (4 required boxes, 2 optional), optional donation or topic choice, statements before, the feed (up to 30 minutes, permanent Stop button), statements and questions after, explanation with the participant code.

Developer switches in the address bar (participants never see them):

    /mirror/index.html?dev=1&demo=insights   jumps straight to a made-up finished session with the insights screens
                                             (add &group=control for the control view)


    /mirror/index.html?dev=1                 shows the sample-export button and the result box
    /mirror/index.html?group=control         forces the control feed (or influence)
    /mirror/index.html?seconds=60            shortens the session for tests

Opened from the plain preview server, nothing is sent anywhere (test version). The real study runs through `server/` (login with email code, group draw in blocks of four, upload): see `server/README.md`.

## Use it on real Instagram

1. Chrome: `chrome://extensions`, switch on **Developer mode**, **Load unpacked**, choose the `extension` folder (or press the reload arrow).
2. Reload Instagram, click the Feed Lens icon, sign in (any email, any 6 digits), accept the consent.
3. Dashboard, **Privacy**: switch on **Collect examples** to get the AI / Real buttons on Instagram.

## Detector demo (works today, no Instagram needed)

    cd /Users/mc/feed-lens/extension
    python3 -m http.server 5180

Open `http://localhost:5180/detector/demo.html`, drop in any video file (mp4, mov, webm). The page cuts 8 pictures, the on-device model scores each one and shows "Likely AI-made", "Likely normal" or "Not sure". The video is not uploaded. The first run loads the 96 MB model.

## On-device detector (Feed Lens extension)

Dashboard, Privacy: **Detect AI videos on this device (experimental)**, off by default. While you watch, up to four small frames (at 0.25, 0.75, 1.75 and 3.25 s of watching) are looked at once in the browser (CLIP image model, 96 MB, ONNX Runtime Web, offscreen page). Labels: `ai`, `real`, `unsure` (close to 50/50) or `unknown` (detector off, failed or video protected). No label is ever made up; AI-against-normal numbers use only `ai` and `real`. Frames are not stored or sent. Short views are judged from their first second only, and accuracy for them has not been measured.
Check-in questions (mood 1 to 5, "was it AI?") are a second switch, off by default, shown after about one video in eight.
Exports: PDF, Excel, JSON, HTML and the Mirror Feed summary file.
Rebuild the model: `cd detector && .venv/bin/python export_model.py`. Test pages (serve the whole `feed-lens` folder): `/extension/detector/test.html` and `/extension/detector/test_small.html`.
Version 0.3.1 adds `wasm-unsafe-eval` to the manifest; without it Chrome blocked the model and the detector never worked in the installed extension. Verified on 4 Dec 2026 by loading the real extension in a test Chromium with a fake instagram.com page.
Tracking was tested on real Instagram on 20-21 Nov 2026. Version 0.3 (labels, check-ins) has only been tested with `dev/extension-mode-test.html?manual=1`, not yet on real Instagram.

## Detector scripts

    cd /Users/mc/feed-lens/detector
    .venv/bin/python evaluate_videos.py     # ready-made detectors on the video set
    .venv/bin/python train_quick.py         # trained judge, checked on unseen videos
