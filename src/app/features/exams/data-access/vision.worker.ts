import { env, InferenceSession, Tensor } from 'onnxruntime-web/wasm';
import {
  assessQuality,
  detectedRegions,
  grayscale,
  lineRegions,
  detectorBand,
  rowMask,
} from './vision-regions';
import { headerZones } from './vision-header-mask';
import { headerWords } from './vision-header';
import { decodeLine, lineTensor, retryNameBand, wordTensor } from './vision-reader';
import type { VisionRequest, VisionReply, VisionResult } from './vision-protocol';

import { loadVisionAsset as asset } from './vision-assets';

async function load(base: string) {
  const [wasm, weights, dict] = await Promise.all([
    asset(base, 'ort-wasm-simd-threaded.wasm'),
    asset(base, 'reader-v5.onnx'),
    asset(base, 'latin-v5.json'),
  ]);
  env.wasm.numThreads = 1;
  env.wasm.wasmBinary = wasm;
  const reader = await InferenceSession.create(weights, { executionProviders: ['wasm'] });
  env.wasm.wasmBinary = undefined;
  const vocab: unknown = JSON.parse(new TextDecoder().decode(dict));
  if (
    !Array.isArray(vocab) ||
    vocab.length !== 838 ||
    vocab[0] !== '' ||
    !vocab.every((v) => typeof v === 'string')
  )
    throw new Error('Invalid alphabet');
  return { reader, vocab };
}

let ready: ReturnType<typeof load> | undefined;
let detector: Promise<InferenceSession> | undefined;

async function infer<T>(
  model: InferenceSession,
  input: Tensor,
  consume: (scores: Float32Array, dims: readonly number[]) => T,
) {
  try {
    const result = await model.run({ [model.inputNames[0]]: input });
    try {
      const output = result[model.outputNames[0]];
      if (!(output.data instanceof Float32Array)) throw new Error('Invalid output');
      return consume(output.data, output.dims);
    } finally {
      Object.values(result).forEach((t) => t.dispose());
    }
  } finally {
    input.dispose();
  }
}
async function detect(base: string, gray: Uint8Array, w: number, h: number) {
  detector ??= asset(base, 'detector-v6.onnx').then((bytes) =>
    InferenceSession.create(bytes, { executionProviders: ['wasm'] }),
  );
  const data = new Float32Array(gray.length * 3);
  for (const [c, mean] of [0.485, 0.456, 0.406].entries()) {
    const deviation = [0.229, 0.224, 0.225][c];
    for (let i = 0; i < gray.length; i++)
      data[c * gray.length + i] = (gray[i] / 255 - mean) / deviation;
  }
  return infer(await detector, new Tensor('float32', data, [1, 3, h, w]), (scores, dims) => {
    if (dims.length !== 4 || dims[2] !== h || dims[3] !== w) throw new Error('Invalid map');
    return detectedRegions(scores, w, h);
  });
}
function recognize(
  reader: InferenceSession,
  vocab: string[],
  region: Parameters<typeof decodeLine>[2],
  { data, stride }: ReturnType<typeof lineTensor>,
) {
  return infer(reader, new Tensor('float32', data, [1, 3, 48, stride]), (scores, dims) => {
    if (dims.length !== 3 || dims[2] !== vocab.length) throw new Error('Invalid vocabulary');
    return decodeLine(scores, vocab, region);
  });
}

async function readHeader(
  image: ImageBitmap,
  reader: InferenceSession,
  vocab: string[],
): Promise<VisionResult> {
  const scale = 1280 / Math.max(image.width, image.height);
  const width = Math.max(1, Math.round(image.width * scale)),
    height = Math.max(1, Math.round(image.height * scale));
  const stripHeight = Math.min(280, height);
  const ctx = new OffscreenCanvas(width, stripHeight).getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.drawImage(image, 0, 0, width, height);
  const gray = grayscale(ctx.getImageData(0, 0, width, stripHeight).data);
  const wordGroups = [];
  const boxes = headerWords(gray, width, stripHeight);
  const zones = headerZones(gray, width, height, boxes);
  // A large margin here reads part of the exercise below the descender.
  // Keep the same two-view budget and use this result for corroboration only.
  const margins = zones?.suggestedHeader ? [0.01, 0.07] : [0.07, 0.17];
  for (const box of boxes) {
    const region = {
      left: box.left / width,
      right: box.right / width,
      top: box.top / height,
      bottom: box.bottom / height,
    };
    const views = [];
    for (const margin of margins) {
      views.push(await recognize(reader, vocab, region, wordTensor(image, region, margin)));
    }
    wordGroups.push(views);
  }
  return {
    wordGroups,
    ...zones,
    lines: [],
    hasInk: wordGroups.length > 0,
  };
}

async function processRequest(req: VisionRequest): Promise<VisionResult> {
  ready ??= load(req.assets);
  const { reader, vocab } = await ready;
  if (req.type === 'load') return { lines: [], hasInk: false };
  const image = await createImageBitmap(req.image);
  try {
    if (req.type === 'words') return await readHeader(image, reader, vocab);
    const scale = 960 / Math.max(image.width, image.height);
    const size = (v: number) => Math.max(32, 32 * Math.round((v * scale) / 32));
    const w = size(image.width),
      h = size(image.height);
    const ctx = new OffscreenCanvas(w, h).getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.drawImage(image, 0, 0, w, h);
    const gray = grayscale(ctx.getImageData(0, 0, w, h).data);
    const warning = assessQuality(gray, w, h);
    const hasInk = gray.some((v) => v < 160);
    const regions =
      req.type === 'lines' ? lineRegions(gray, w, h) : await detect(req.assets, gray, w, h);
    const lines = [];
    for (const region of regions) {
      const { inkBand, gain } =
        req.type === 'detect'
          ? detectorBand(gray, w, h, region)
          : { inkBand: rowMask(region, w, h), gain: 1 };
      const read = (crop: typeof region, contrast: number) =>
        recognize(reader, vocab, region, lineTensor(image, crop, contrast));
      let line = await read(inkBand?.strips ? inkBand : region, gain);
      if (gain > 1 && inkBand && !inkBand.strips && retryNameBand(line)) {
        const tight = await read(inkBand, 1);
        if (tight.confidence > line.confidence) line = tight;
      }
      if (!line.text) continue;
      lines.push({ ...line, inkBand });
    }
    return { lines, hasInk, warning };
  } finally {
    image.close();
  }
}
self.addEventListener('message', (e: MessageEvent<VisionRequest>) => {
  const reply = (result: VisionResult | null) =>
    self.postMessage({ id: e.data.id, result } satisfies VisionReply);
  void processRequest(e.data).then(reply, () => reply(null));
});
