import {
  outputSize,
  paintRegions,
  paperCorners,
  type ImageRequest,
  type ImageResponse,
  type ProcessedPhoto,
} from './image-preprocessing.cpu';

interface Kernel {
  memory: WebAssembly.Memory;
  reserve: (length: number) => number;
  rectify: (
    w: number,
    h: number,
    width: number,
    height: number,
    contrast: number,
    ...corners: number[]
  ) => number;
  enhance: (w: number, h: number) => void;
  redact: (w: number, h: number, x: number, y: number, x1: number, y1: number) => void;
}

async function kernel(url: string): Promise<Kernel> {
  if (new URL(url).origin !== self.location.origin) throw new Error('Módulo no local');
  const res = await fetch(url, { mode: 'same-origin', redirect: 'error' });
  if (!res.ok) throw new Error('Módulo no disponible');
  const { instance } = await WebAssembly.instantiate(await res.arrayBuffer());
  return instance.exports as unknown as Kernel;
}

async function processPhoto({ job, wasmUrl }: ImageRequest): Promise<ProcessedPhoto> {
  const wasm = await kernel(wasmUrl);
  const source = await createImageBitmap(job.blob, { imageOrientation: 'from-image' });
  const ratio = Math.min(
    1,
    3000 / Math.max(source.width, source.height),
    Math.sqrt(7_000_000 / (source.width * source.height)),
  );
  const w = Math.round(source.width * ratio),
    h = Math.round(source.height * ratio);
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  try {
    if (!ctx || w < 16 || h < 16) throw new Error('Foto ilegible');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(source, 0, 0, w, h);
  } finally {
    source.close();
  }
  const pixels = ctx.getImageData(0, 0, w, h);
  const size = w * h * 4;
  const start = wasm.reserve(job.kind === 'protect' ? size : size * 2);
  new Uint8ClampedArray(wasm.memory.buffer, start, size).set(pixels.data);
  let width = w,
    height = h,
    offset = 0;
  if (job.kind === 'prepare') {
    const { corners, turn, contrast } = job.geometry;
    const ordered = corners ?? paperCorners(pixels);
    const quad = ordered.map((_, i) => ordered[(i + 4 - turn) % 4]);
    [width, height] = outputSize(w, h, quad);
    offset = wasm.rectify(
      w,
      h,
      width,
      height,
      Number(contrast),
      ...quad.flatMap((p) => [p.x, p.y]),
    );
    if (offset !== size) throw new Error('Encuadre inválido');
    canvas.width = width;
    canvas.height = height;
  } else {
    // Preserve the exact OCR input. Apply the visual correction only to the
    // outgoing copy and always paint privacy masks last.
    if (job.contrast) wasm.enhance(w, h);
    for (const r of paintRegions(job.masks)) {
      if (!(
        0 <= r.left &&
        r.left < r.right &&
        r.right <= 1 &&
        0 <= r.top &&
        r.top < r.bottom &&
        r.bottom <= 1
      ))
        throw new Error('Zona inválida');
      wasm.redact(
        w,
        h,
        Math.floor(w * r.left),
        Math.floor(h * r.top),
        Math.ceil(w * r.right),
        Math.ceil(h * r.bottom),
      );
    }
  }
  const rgba = new Uint8ClampedArray(
    wasm.memory.buffer as ArrayBuffer,
    start + offset,
    width * height * 4,
  );
  ctx.putImageData(new ImageData(rgba, width, height), 0, 0);
  const blob = await canvas.convertToBlob(
    job.kind === 'prepare'
      ? { type: 'image/png' }
      : { type: 'image/jpeg', quality: job.contrast ? 0.88 : 0.95 },
  );
  return { blob, width, height };
}

self.addEventListener('message', (event: MessageEvent<ImageRequest>) => {
  const { id } = event.data;
  const reply = (result: ProcessedPhoto | null) =>
    self.postMessage({ id, result } satisfies ImageResponse);
  void processPhoto(event.data).then(reply, () => reply(null));
});
