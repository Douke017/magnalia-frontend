import type { Mask } from './image-preprocessing.cpu';
import type { Reading } from './photo-identity';
import { MIN_NAME_SCORE } from './vision-protocol';

// A second view may remove printed context. Never drop operators or digits
// from a mixed reading to turn it into an apparent name.
export function retryNameBand(line: Reading): boolean {
  return (
    line.confidence < MIN_NAME_SCORE &&
    !/[^\p{L}\p{M}\s:.,'’-]/u.test(line.text) &&
    (line.text.match(/\p{L}{2,}/gu)?.length ?? 0) >= 2
  );
}

export function decodeLine(scores: Float32Array, vocab: readonly string[], region: Mask): Reading {
  if (vocab.length < 2 || scores.length % vocab.length || !scores.length)
    throw new Error('Invalid recognition tensor');
  let text = '',
    previous = 0,
    total = 0,
    n = 0;
  for (let t = 0; t < scores.length; t += vocab.length) {
    let best = 0;
    for (let j = 0; j < vocab.length; j++) {
      const score = scores[t + j];
      if (!Number.isFinite(score) || score < 0 || score > 1.001)
        throw new Error('Invalid CTC score');
      if (score > scores[t + best]) best = j;
    }
    if (best && best !== previous) {
      text += vocab[best];
      total += scores[t + best];
      n++;
    }
    previous = best;
  }
  return { text: text.trim(), confidence: n ? (100 * total) / n : 0, region };
}

export function wordTensor(image: ImageBitmap, box: Mask, margin: number) {
  const x = box.left * image.width,
    y = box.top * image.height;
  const h = (box.bottom - box.top) * image.height,
    w = (box.right - box.left) * image.width;
  const pad = Math.round(h * margin);
  const width = Math.max(1, Math.min(960, Math.round((48 * (w + 2 * pad)) / (h + 2 * pad))));
  const ctx = new OffscreenCanvas(width, 48).getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.drawImage(image, x - pad, y - pad, w + 2 * pad, h + 2 * pad, 0, 0, width, 48);
  return pixelsToTensor(ctx.getImageData(0, 0, width, 48).data, width, 1);
}

export function lineTensor(source: ImageBitmap, box: Mask, gain = 1) {
  const first = box.strips?.[0],
    last = box.strips?.at(-1);
  const x = Math.floor(box.left * source.width),
    y = Math.floor(box.top * source.height);
  const w = Math.ceil(box.right * source.width) - x,
    h = first
      ? Math.round((first.bottom - first.top) * source.height)
      : Math.ceil(box.bottom * source.height) - y;
  const pad = Math.max(1, Math.round(h * 0.09));
  const width = Math.max(1, Math.min(960, Math.round((48 * (w + 2 * pad)) / (h + 2 * pad))));
  const canvas = new OffscreenCanvas(width, 48);
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, 48);
  const dx = (pad * width) / (w + 2 * pad),
    dy = (pad * 48) / (h + 2 * pad);
  if (first && last) {
    // Deskew the recognition input only. The source and all masks stay in
    // the same page coordinates.
    const rise = (last.top - first.top) * source.height;
    ctx.beginPath();
    ctx.rect(dx, dy, width - 2 * dx, 48 - 2 * dy);
    ctx.clip();
    ctx.translate(dx, dy);
    ctx.scale((width - 2 * dx) / w, (48 - 2 * dy) / h);
    ctx.transform(1, -rise / w, 0, 1, 0, 0);
    ctx.drawImage(source, -x, -first.top * source.height);
  } else {
    ctx.drawImage(source, x, y, w, h, dx, dy, width - 2 * dx, 48 - 2 * dy);
  }
  const pixels = ctx.getImageData(0, 0, width, 48).data;
  return pixelsToTensor(pixels, width, gain);
}

function pixelsToTensor(pixels: Uint8ClampedArray, width: number, gain: number) {
  const stride = Math.max(width, 320);
  const plane = stride * 48;
  const data = new Float32Array(plane * 3);
  for (let j = 0; j < 48; j++)
    for (let i = 0; i < width; i++) {
      const offset = (j * width + i) * 4;
      const idx = j * stride + i;
      for (let c = 0; c < 3; c++) {
        const normalized = pixels[offset + 2 - c] / 127.5 - 1;
        data[idx + c * plane] = Math.max(-1, Math.min(1, normalized * gain));
      }
    }
  return { data, stride };
}
