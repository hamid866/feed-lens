"""Builds the on-device detector for the Feed Lens extension.

1. Trains the final small classifier on the CLIP features of the 97 labelled videos (results/clip_features.npz).
2. Exports the CLIP image encoder to ONNX (it runs in the browser, on the user's own device; no frame leaves it),
   makes a small 8-bit copy, and checks that the small copy gives the same answers as the original.
3. Writes extension/detector/clip_int8.onnx and extension/detector/head.json.

Run:  .venv/bin/python export_model.py
"""
import json
import os

import numpy as np
import onnxruntime as ort
import torch
from onnxruntime.quantization import QuantType, quantize_dynamic
from PIL import Image
from sklearn.linear_model import LogisticRegressionCV
from sklearn.model_selection import StratifiedGroupKFold
from transformers import CLIPModel, CLIPProcessor

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'extension', 'detector')
CLIP_ID = 'openai/clip-vit-base-patch32'
UNSURE_MARGIN = 0.2          # video score within 0.2 of 0.5 is shown as "unsure" (see train_quick.py: 56% answered, 89% right)
os.makedirs(OUT, exist_ok=True)


class Encoder(torch.nn.Module):
    def __init__(self, clip):
        super().__init__()
        self.clip = clip

    def forward(self, pixel_values):
        feats = self.clip.get_image_features(pixel_values=pixel_values)
        return torch.nn.functional.normalize(feats, dim=-1)


def main():
    data = np.load(os.path.join(HERE, 'results', 'clip_features.npz'), allow_pickle=True)
    x, y, group = data['x'], data['y'], data['group']
    inner = list(StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=0).split(x, y, group))
    head = LogisticRegressionCV(Cs=[0.1, 1, 10, 100], cv=inner, max_iter=3000, scoring='roc_auc').fit(x, y)
    print('head trained: C=%s, frames=%d, videos=%d' % (head.C_[0], len(y), len(set(group))))

    processor = CLIPProcessor.from_pretrained(CLIP_ID)
    clip = CLIPModel.from_pretrained(CLIP_ID).eval()
    enc = Encoder(clip).eval()
    dummy = torch.zeros(1, 3, 224, 224)
    fp32 = os.path.join(OUT, 'clip_fp32.onnx')
    torch.onnx.export(enc, dummy, fp32, input_names=['pixel_values'], output_names=['embedding'],
                      dynamic_axes={'pixel_values': {0: 'batch'}, 'embedding': {0: 'batch'}}, opset_version=17, dynamo=False)
    int8 = os.path.join(OUT, 'clip_int8.onnx')
    quantize_dynamic(fp32, int8, weight_type=QuantType.QInt8, op_types_to_quantize=['MatMul'])
    print('sizes: fp32 %.0f MB, int8 %.0f MB' % (os.path.getsize(fp32) / 1e6, os.path.getsize(int8) / 1e6))

    # parity check on 24 real frames: original model vs ONNX fp32 vs ONNX int8
    manifest = json.load(open(os.path.join(HERE, 'data', 'videos', 'manifest.json')))['items']
    paths = [os.path.join(HERE, f) for it in manifest[::4] for f in it['frames'][:1]][:24]
    images = [Image.open(p).convert('RGB') for p in paths]
    pv = processor(images=images, return_tensors='pt')['pixel_values']
    with torch.no_grad():
        ref = enc(pv).numpy()
    for name, path in (('fp32', fp32), ('int8', int8)):
        sess = ort.InferenceSession(path, providers=['CPUExecutionProvider'])
        got = sess.run(None, {'pixel_values': pv.numpy()})[0]
        cos = (ref * got).sum(1) / (np.linalg.norm(ref, axis=1) * np.linalg.norm(got, axis=1))
        p_ref = 1 / (1 + np.exp(-(ref @ head.coef_[0] + head.intercept_[0])))
        p_got = 1 / (1 + np.exp(-(got @ head.coef_[0] + head.intercept_[0])))
        print('%s: cosine to original min %.4f mean %.4f; frame score difference max %.3f' % (name, cos.min(), cos.mean(), np.abs(p_ref - p_got).max()))
    os.remove(fp32)

    json.dump({'model': CLIP_ID, 'input': 'pixel_values 1x3x224x224', 'mean': [0.48145466, 0.4578275, 0.40821073], 'std': [0.26862954, 0.26130258, 0.27577711],
               'weights': [float(v) for v in head.coef_[0]], 'bias': float(head.intercept_[0]), 'unsure_margin': UNSURE_MARGIN,
               'trained_on': '%d labelled short videos (public research dataset), 8 frames each' % len(set(group)),
               'note': 'Estimates only: about 78% right on unseen videos in a quick test. Labels are shown as estimates.'},
              open(os.path.join(OUT, 'head.json'), 'w'))
    print('written to', os.path.abspath(OUT))


if __name__ == '__main__':
    main()
