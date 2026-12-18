#!/usr/bin/env python3
"""Makes test videos with Wan 2.2 TI2V-5B and measures how long each one takes.

Run it on a computer with an NVIDIA GPU (see run.sh). Every video is vertical, about 5 seconds, without sound.
The settings follow the model's Diffusers example (121 frames, 50 steps, guidance 5.0, 24 fps),
turned to vertical (704 wide, 1280 high), with a short English "negative prompt" of our own.

All prompts are invented scenes: no real people, no brands, no news events. The videos are AI-made and
results.csv records the model, prompt and seed of each, so that they can be labelled as AI-made later.

Usage:  python3 test_videos.py             all 20 videos (videos already made are skipped)
        python3 test_videos.py --count 1   only the first one, as a first check
        python3 test_videos.py --offload   if the GPU has less than about 40 GB (slower)
"""
import argparse
import csv
import time
from pathlib import Path

MODEL = 'Wan-AI/Wan2.2-TI2V-5B-Diffusers'
WIDTH, HEIGHT, FRAMES, STEPS, GUIDANCE, FPS = 704, 1280, 121, 50, 5.0, 24
NEGATIVE = 'blurry, low quality, text, subtitles, watermark, logo, distorted face, deformed hands, extra fingers, still picture'
STYLE = ', vertical phone video, natural light, realistic'
FIELDS = ['file', 'topic', 'prompt', 'seed', 'model', 'seconds', 'peak_gpu_gb', 'width', 'height', 'frames', 'steps']

PROMPTS = [
    ('kittens', 'a small orange kitten chases a ball of wool across a wooden floor'),
    ('kittens', 'two grey kittens fall asleep together in a cardboard box'),
    ('kittens', 'a kitten carefully pushes a paper cup off a table and looks into the camera'),
    ('knitting', 'close-up of two hands knitting a red scarf with wooden needles'),
    ('knitting', 'a finished green knitted sweater is unfolded on a bed next to balls of yarn'),
    ('cooking', 'a fried egg sizzles in a black cast iron pan on a gas stove'),
    ('cooking', 'hands rub oil into a clean cast iron skillet with a cloth'),
    ('cooking', 'fresh bread is lifted out of a cast iron pot, steam rising'),
    ('football', 'an adult amateur player takes a free kick on a small grass pitch in the evening'),
    ('football', 'a goalkeeper in a plain yellow shirt dives and saves a ball'),
    ('gaming', 'a desk with a glowing keyboard and a game controller in a dark room, slow camera move'),
    ('gaming', 'a cartoon knight jumps between floating stones in a colourful video game world'),
    ('makeup', 'close-up of an adult applying red lipstick in front of a round mirror'),
    ('makeup', 'makeup brushes and powder compacts arranged on a table, a hand picks one brush'),
    ('dating', 'two adults laugh over coffee at a small cafe table by the window'),
    ('dating', 'an adult holding a small bunch of flowers waits on a park bench and smiles'),
    ('street food', 'a busy food street at night with colourful lights, skewers cooking over charcoal'),
    ('street food', 'milk tea is poured from a height into small glasses at a roadside stall'),
    ('travel', 'a mountain lake at sunrise with mist moving over the water'),
    ('travel', 'view from a train window passing green fields and small houses'),
]


def estimate(seconds_per_video, videos):
    """Days of non-stop work on one GPU."""
    return videos * seconds_per_video / 86400


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--count', type=int, default=len(PROMPTS))
    parser.add_argument('--offload', action='store_true')
    args = parser.parse_args()

    import torch
    from diffusers import AutoencoderKLWan, WanPipeline
    from diffusers.utils import export_to_video

    if not torch.cuda.is_available():
        raise SystemExit('No NVIDIA GPU was found. Run this on the server, not on your Mac.')
    gpu = torch.cuda.get_device_properties(0)
    print('GPU: %s, %.0f GB' % (gpu.name, gpu.total_memory / 1e9), flush=True)

    out = Path(__file__).resolve().parent / 'videos'
    out.mkdir(exist_ok=True)
    table = out / 'results.csv'

    print('Loading the model (the first time it downloads about 34 GB) ...', flush=True)
    start = time.time()
    vae = AutoencoderKLWan.from_pretrained(MODEL, subfolder='vae', torch_dtype=torch.float32)
    pipe = WanPipeline.from_pretrained(MODEL, vae=vae, torch_dtype=torch.bfloat16)
    if args.offload:
        pipe.enable_model_cpu_offload()
    else:
        pipe.to('cuda')
    print('Model ready after %.0f seconds.' % (time.time() - start), flush=True)

    for number, (topic, prompt) in enumerate(PROMPTS[:max(0, args.count)], start=1):
        name = '%02d_%s.mp4' % (number, topic.replace(' ', '_'))
        if (out / name).exists():
            print('%s is already there, skipped.' % name, flush=True)
            continue
        seed = 1000 + number
        torch.cuda.reset_peak_memory_stats()
        start = time.time()
        frames = pipe(prompt=prompt + STYLE, negative_prompt=NEGATIVE, height=HEIGHT, width=WIDTH, num_frames=FRAMES,
                      num_inference_steps=STEPS, guidance_scale=GUIDANCE,
                      generator=torch.Generator('cuda').manual_seed(seed)).frames[0]
        export_to_video(frames, str(out / (name + '.part.mp4')), fps=FPS)
        (out / (name + '.part.mp4')).rename(out / name)     # only a finished video gets the final name
        seconds = time.time() - start
        peak = torch.cuda.max_memory_allocated() / 1e9
        new = not table.exists()
        with open(table, 'a', newline='', encoding='utf-8') as f:
            writer = csv.DictWriter(f, fieldnames=FIELDS)
            if new:
                writer.writeheader()
            writer.writerow({'file': name, 'topic': topic, 'prompt': prompt + STYLE, 'seed': seed, 'model': MODEL,
                             'seconds': round(seconds, 1), 'peak_gpu_gb': round(peak, 1), 'width': WIDTH,
                             'height': HEIGHT, 'frames': FRAMES, 'steps': STEPS})
        print('%s done in %.0f seconds, %.1f GB GPU memory.' % (name, seconds, peak), flush=True)

    if not table.exists():
        return
    with open(table, newline='', encoding='utf-8') as f:
        times = [float(row['seconds']) for row in csv.DictReader(f)]
    mean = sum(times) / len(times)
    print('\nSUMMARY')
    print('Videos made: %d' % len(times))
    print('Average time per video: %.0f seconds (%.1f minutes)' % (mean, mean / 60))
    print('2,000 videos:  about %.1f days non-stop on one GPU' % estimate(mean, 2000))
    print('10,000 videos: about %.1f days non-stop on one GPU' % estimate(mean, 10000))


if __name__ == '__main__':
    main()
