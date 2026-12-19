# The 20-video test

Makes 20 short AI videos with Wan 2.2 (5B) on the professor's GPU server and measures the time per video.

**Before you start**
- Ask if the GPU is free. Master's students finishing their thesis come first.
- The first run downloads about 34 GB (the model, from Hugging Face) plus a few GB of Python packages.

In the commands below, replace `USERNAME` and `SERVER` with your own server login. Tailscale must be on.

**1. Copy this folder to the server** (run on your Mac)

```bash
scp -r ~/feed-lens/video_test USERNAME@SERVER:~/
```

**2. Log in** (run on your Mac)

```bash
ssh USERNAME@SERVER
```

**3. Look at the GPU** (on the server): is it free, and how much memory does it have?

```bash
nvidia-smi
```

**4. Make one video first**

```bash
bash ~/video_test/run.sh --count 1
```

If your part of the GPU has less than about 40 GB, add `--offload` (slower).

**5. Make all 20** (keeps running if you close the window)

```bash
nohup bash ~/video_test/run.sh > ~/video_test/log.txt 2>&1 &
```

**6. Watch the progress** (press Ctrl+C to stop watching; the work goes on)

```bash
tail -f ~/video_test/log.txt
```

**7. Get the videos back** (run on your Mac)

```bash
scp -r USERNAME@SERVER:~/video_test/videos ~/feed-lens/video_test/
```

`videos/results.csv` has the time and GPU memory for every video. The end of the log shows how long 2,000 and 10,000 videos would take.

If your server uses a job system (for example Slurm), do not run step 4 or 5 directly. Ask how to start a job.

If something fails, copy the last lines of the log. They show what went wrong.
