/* On-device AI-video detector for Feed Lens.
   Runs the CLIP image model (8-bit ONNX, about 96 MB) with ONNX Runtime Web in this browser, then a small classifier on top.
   Frames never leave the device. Works in a page or an offscreen document (needs ort.wasm.min.js loaded first).

   FLDetector.init(baseUrl)           loads the model once (baseUrl = folder of this file, ends with "/")
   FLDetector.classify(frames)        frames = array of ImageBitmap / canvas / video / ImageData (4 to 8 are enough)
                                      -> { label: 'ai' | 'real' | 'unsure', score, frames }
   The score is the mean AI probability over the frames. Trained with Shofo and GenBuster-Bench videos (detector/genbuster_trial.py). About 72% right on the
   Shofo test and 86% on a GenBuster test (4 Dec 2026); not measured on Instagram, so the result is an estimate. A score close to 0.5 gives 'unsure'. */
(function (root) {
  var session = null, head = null, canvas = null, ctx = null, loading = null;
  var SIZE = 224;

  function makeCanvas() {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(SIZE, SIZE);
    var c = document.createElement('canvas'); c.width = c.height = SIZE; return c;
  }

  function init(baseUrl) {
    if (loading) return loading;
    loading = (async function () {
      var ort = root.ort;
      if (!ort) throw new Error('ort.wasm.min.js must be loaded first');
      ort.env.wasm.wasmPaths = baseUrl + 'ort/';
      ort.env.wasm.numThreads = 1;                    // no threads: works without cross-origin isolation
      head = await (await fetch(baseUrl + 'head.json')).json();
      var buf = await (await fetch(baseUrl + 'clip_int8.onnx')).arrayBuffer();
      session = await ort.InferenceSession.create(buf, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
      canvas = makeCanvas();
      ctx = canvas.getContext('2d', { willReadFrequently: true });
      return head;
    })();
    return loading;
  }

  function dims(src) {
    return { w: src.videoWidth || src.naturalWidth || src.displayWidth || src.width, h: src.videoHeight || src.naturalHeight || src.displayHeight || src.height };
  }

  // Same steps as the CLIP processor: shortest side to 224, centre crop 224, scale to 0..1, subtract mean, divide by std.
  function toTensor(src) {
    var d = dims(src), s = SIZE / Math.min(d.w, d.h);
    var nw = Math.max(SIZE, Math.round(d.w * s)), nh = Math.max(SIZE, Math.round(d.h * s));
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, SIZE, SIZE);
    if (typeof ImageData !== 'undefined' && src instanceof ImageData) {
      var tmp = new OffscreenCanvas(d.w, d.h); tmp.getContext('2d').putImageData(src, 0, 0); src = tmp;
    }
    ctx.drawImage(src, (SIZE - nw) / 2, (SIZE - nh) / 2, nw, nh);
    var px = ctx.getImageData(0, 0, SIZE, SIZE).data, n = SIZE * SIZE, out = new Float32Array(3 * n);
    for (var i = 0; i < n; i++) {
      for (var c = 0; c < 3; c++) out[c * n + i] = (px[i * 4 + c] / 255 - head.mean[c]) / head.std[c];
    }
    return out;
  }

  async function frameScore(src) {
    var t = new root.ort.Tensor('float32', toTensor(src), [1, 3, SIZE, SIZE]);
    var res = await session.run({ pixel_values: t });
    var emb = res.embedding.data, z = head.bias;
    for (var i = 0; i < emb.length; i++) z += emb[i] * head.weights[i];
    return 1 / (1 + Math.exp(-z));
  }

  async function classify(frames) {
    if (!session) throw new Error('call init() first');
    var sum = 0;
    for (var i = 0; i < frames.length; i++) sum += await frameScore(frames[i]);
    var score = frames.length ? sum / frames.length : 0.5;
    var label = Math.abs(score - 0.5) < head.unsure_margin ? 'unsure' : (score >= 0.5 ? 'ai' : 'real');
    return { label: label, score: score, frames: frames.length };
  }

  // Per-frame scores (for showing them), and the decision from a list of scores.
  async function scoreFrames(frames) {
    if (!session) throw new Error('call init() first');
    var out = [];
    for (var i = 0; i < frames.length; i++) out.push(await frameScore(frames[i]));
    return out;
  }
  function decide(scores) {
    var score = scores.length ? scores.reduce(function (a, b) { return a + b; }, 0) / scores.length : 0.5;
    return { label: Math.abs(score - 0.5) < head.unsure_margin ? 'unsure' : (score >= 0.5 ? 'ai' : 'real'), score: score, frames: scores.length };
  }

  root.FLDetector = { init: init, classify: classify, scoreFrames: scoreFrames, decide: decide };
})(typeof self !== 'undefined' ? self : this);
