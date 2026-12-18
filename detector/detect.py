"""The AI judge: gives an image a score between 0 (looks real) and 1 (looks AI-generated).

It uses a ready-made image classifier from Hugging Face. A video is judged by scoring
several frames from it and averaging the scores (see score_frames).
"""
import re

import torch
from PIL import Image
from transformers import AutoImageProcessor, AutoModelForImageClassification

# Words that mean "AI-generated" in a model's output labels, for example "artificial", "AI", "fake".
AI_WORDS = re.compile(r'\b(ai|artificial|fake|generated|synthetic|deepfake)\b', re.IGNORECASE)


def pick_device():
    if torch.backends.mps.is_available():
        return 'mps'          # the Apple GPU
    return 'cuda' if torch.cuda.is_available() else 'cpu'


class Detector:
    def __init__(self, model_id):
        self.model_id = model_id
        self.device = pick_device()
        self.processor = AutoImageProcessor.from_pretrained(model_id)
        self.model = AutoModelForImageClassification.from_pretrained(model_id).to(self.device).eval()
        labels = self.model.config.id2label
        self.ai_index = [i for i, name in labels.items() if AI_WORDS.search(re.sub(r'[_\-]', ' ', str(name)))]
        if len(self.ai_index) != 1:
            raise ValueError('Could not tell which label means AI for %s: %s' % (model_id, labels))
        self.ai_index = int(self.ai_index[0])
        self.labels = labels

    @torch.no_grad()
    def score_images(self, images, batch_size=16):
        """Returns one number per image: how likely it is AI-generated (0 to 1)."""
        scores = []
        for start in range(0, len(images), batch_size):
            batch = [img.convert('RGB') for img in images[start:start + batch_size]]
            inputs = self.processor(images=batch, return_tensors='pt').to(self.device)
            probabilities = self.model(**inputs).logits.softmax(dim=-1)
            scores.extend(probabilities[:, self.ai_index].float().cpu().tolist())
        return scores

    def score_paths(self, paths):
        images = [Image.open(p) for p in paths]
        return self.score_images(images)

    def score_frames(self, frames):
        """Judges a video from a few of its frames: the average of the frame scores."""
        scores = self.score_images(frames)
        return sum(scores) / len(scores)
