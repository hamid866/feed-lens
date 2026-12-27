# The 20-video test

Makes 20 short AI videos with Wan 2.2 (5B) and measures the time per video.

**Before you start**
- You need a computer with an NVIDIA GPU, with this folder copied onto it. Run the commands inside this folder.
- The first run downloads about 34 GB (the model, from Hugging Face) plus a few GB of Python packages.

**1. Look at the GPU**: is it free, and how much memory does it have?

```bash
nvidia-smi
```

**2. Make one video first**

```bash
bash run.sh --count 1
```

If your part of the GPU has 40 GB or less, add `--offload` (slower).

**3. Make all 20** (keeps running if you close the window)

```bash
nohup bash run.sh > log.txt 2>&1 &
```

**4. Watch the progress** (press Ctrl+C to stop watching; the work goes on)

```bash
tail -f log.txt
```

`videos/results.csv` has the time and GPU memory for every video. The end of the log shows how long 2,000 and 10,000 videos would take.

If the computer uses a job system (for example Slurm), do not run step 2 or 3 directly. Ask how to start a job.

If something fails, copy the last lines of the log. They show what went wrong.

## The same in a notebook, with voice

If your GPU computer offers Jupyter, upload `make_videos.ipynb` and run the cells from top to bottom. It makes the 20 videos, adds one short English line of speech to each (voice: Kokoro) and packs everything into `mirror_videos_done.zip`.

Then unpack the zip and add the videos to the app (unpublish the study first if one is published):

```bash
python3 server/import_videos.py PATH_TO_FOLDER
```
