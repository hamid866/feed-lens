# How to use Mirror

Mirror is an Instagram-like app for research. You (the researcher) make posts and choose who sees what.
Other people (participants) scroll the feed. Then you read the results.

## Start
On Hamid's Mac, Mirror starts by itself at login. In the Feed Lens dashboard, click **Research → Researcher dashboard**,
or open http://localhost:8080/researcher/ .

On another Mac: double-click **Start Mirror.command** in the `feed-lens` folder and keep the black window open.

If the page asks for a key and you forgot it, run this in Terminal and choose a new password:

    python3 ~/feed-lens/server/set_key.py

## The four steps

### 1. Posts
- **New post**: write one yourself. You can add a picture and a link.
- **Write with AI**: say what the posts are about, press **Write**, read the drafts, untick bad ones, press **Add**.
- **Everyday** posts are normal content. **Campaign** posts are the ones you want to test.

### 2. Study
1. Press **New study**.
2. In a group, press **Inject a post** and choose your post. A group without one is the comparison group.
3. Keep the timer, or untick it.
4. Press **Save and publish**.

While a study is published, everyday posts are locked. To change them, press **Unpublish to edit**
(or **Stop (unpublish)** if people have already taken part).
A study that people took part in cannot be changed: press **Copy study**.

### 3. Preview
Choose a group and scroll. This is what a participant sees. Nothing is recorded.

### 4. Results
After people have taken part, compare the groups. Download the CSV files for your analysis.

## Short videos (like TikTok)
1. **Posts → New post → Video**: choose an MP4 file (up to 40 MB), then **Save post**.
2. **Study → New study** (or **Copy study**) → **App look: Short videos**.
3. **Save and publish**. People swipe up for the next post and tap a video to hear it.

To add many videos at once (for example from the GPU server), unpublish the study first, then:

    cd ~/feed-lens/server && python3 import_videos.py ~/Downloads/videos --topic memes

The phone app (APK) does not have videos or this look yet.

## Take part (as a participant)
- **From the dashboard:** press **Open Mirror Feed**. It opens the study page in a new tab.
  To donate, first press **Export → Mirror Feed file**, then choose that file on the donate screen.
- **On this Mac:** open http://localhost:8080/?dev=1 . With `?dev=1` the login code is filled in for you (practice only).
- **Friends on an Android phone:** send them `docs/android/MirrorFeed.apk` through Google Drive.
  They choose **Offline demo**. Their sessions are **not** sent to your results, and the demo shows the
  example study, not the study you published.

## Before real participants
This is practice mode on your own computer. A real study needs the university server, the ethics approval
and an empty data folder.
