// Runs inside the offscreen page. Receives small JPEG frames, answers with the detector's estimate, keeps nothing.
(function () {
  const base = chrome.runtime.getURL('detector/');

  // dataUrls -> {ok, label: 'ai'|'real'|'unsure', score}
  async function classifyDataUrls(dataUrls) {
    await FLDetector.init(base);
    const frames = [];
    for (const u of dataUrls) frames.push(await createImageBitmap(await (await fetch(u)).blob()));
    try {
      const r = await FLDetector.classify(frames);
      return { ok: true, label: r.label, score: r.score, frames: r.frames };
    } finally { frames.forEach((f) => f.close && f.close()); }
  }
  self.FLClassifyDataUrls = classifyDataUrls;

  // One video at a time: the model and its canvas are shared.
  let queue = Promise.resolve();
  const inTurn = (frames) => { const next = queue.then(() => classifyDataUrls(frames)); queue = next.catch(() => {}); return next; };

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || message.type !== 'fl:offscreen-classify') return;
    inTurn(message.frames).then(sendResponse).catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e).slice(0, 70) }));
    return true;
  });
})();
