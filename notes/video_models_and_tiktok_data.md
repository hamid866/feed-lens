# Video models and TikTok data

Checked on 18 December 2026. For the meeting with Prof. Ratkovic.

## 1. Open video models

| Model | Licence | Sound | What it needs | My view |
|---|---|---|---|---|
| [Wan 2.2 TI2V-5B](https://huggingface.co/Wan-AI/Wan2.2-TI2V-5B) | Apache 2.0 | No | at least 24 GB GPU memory | **Start with this.** Small, simple licence, makes vertical video (704 x 1280, about 5 s) |
| [LTX-2.5](https://huggingface.co/Lightricks/LTX-2.5) | LTX community licence, free under $10M yearly revenue | Yes | not stated on the model page | Try second, if sound is needed. Download needs sharing contact details |
| [Kandinsky 6.0](https://huggingface.co/kandinskylab/Kandinsky-6.0-FastGen-PDD) | MIT | Yes | 29B model, does not fit in 80 GB without offloading | Later. Heavy. 480 x 864, 5 s. Download needs sharing details |
| [HunyuanVideo 1.5](https://github.com/Tencent-Hunyuan/HunyuanVideo-1.5/blob/main/LICENSE) | Tencent community licence | - | 14 GB | **Do not use.** The licence does not apply in the EU |

### How long would it take?

The Wan 2.2 page says one 5-second 720p video takes under 9 minutes on one consumer graphics card.
Using 9 minutes as the slow case, on one GPU:

| Videos | Non-stop | At 2 days a week |
|---|---|---|
| 2,000 | about 12.5 days | about 6 weeks |
| 10,000 | about 62 days | about 31 weeks |

A faster graphics card will probably need less time, but I found no measured time for this model on it.
**Test 20 videos first** and measure.

## 2. TikTok data that researchers may use

### a) TikTok Research API
([who may apply](https://developers.tiktok.com/products/research-api/), [FAQ](https://developers.tiktok.com/doc/research-api-faq), [terms](https://www.tiktok.com/legal/page/global/terms-of-service-research-api/en))

- Academic institutions in the EEA can apply. Proof of ethics review is needed. TikTok says to expect a reply within about 4 weeks.
- PhD students need a professor's letter. Master's students are not mentioned.
- The main researcher can add up to 9 collaborators. **Suggestion: Prof. Ratkovic applies and I am added.**
- Data may be used only for the approved research and may not be passed on. TikTok users' content may not be distributed without the rights.
  So we most likely **cannot show these videos inside our app**.
- The pages I read do not say that the API gives video files.

### b) Data donation
People request their own TikTok data (GDPR right) and give it to the study.
It contains the watch history as links, not the video files.
Example: [Zannettou et al., CHI 2024](https://dl.acm.org/doi/10.1145/3613904.3642433), 347 users, 9.2 million viewed videos.

### c) Ready-made video dataset
[MicroLens](https://github.com/westlake-repl/MicroLens) is a research dataset of short videos, with the video files.
It is **not** TikTok (the [paper](https://arxiv.org/abs/2309.15379) does not name the platform), and I found no clear licence.
Ask the authors before using it, and do not show the videos to participants without their permission.

## Conclusion

- For a TikTok-like app, **AI-made videos are the safe choice**.
- Real TikTok data is useful for **analysis** (API or donation), not as videos in our app.
- I found no TikTok video set that clearly allows showing the videos to participants.

## Not checked
- The EU's [data access portal for vetted researchers](https://data-access.dsa.ec.europa.eu/) (Digital Services Act): the page could not be read.
- The full licence texts of Wan 2.2, LTX-2.5 and Kandinsky (only the model pages).
