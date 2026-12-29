import type { Page } from 'tesseract.js';
import { DOCUMENT, Injectable, inject } from '@angular/core';
import type {
  Geometry,
  Mask,
  ImageJob,
  ImageRequest,
  ImageResponse,
  ProcessedPhoto,
} from './image-preprocessing.cpu';
import { checkIdentity, type Reading, type Candidate, type PageIdentity } from './photo-identity';
import { EXAM_LIMITS } from './exams-contract.types';

export interface PageSettings {
  readonly geometry: Geometry;
  readonly masks: readonly Mask[];
  readonly identity: PageIdentity;
}
export interface ProtectedPage extends PageSettings {
  readonly file: File;
}

@Injectable({ providedIn: 'root' })
export class ImagePreprocessingService {
  private readonly document = inject(DOCUMENT);
  private readonly assets = new URL('local/', this.document.baseURI);

  async preparePage(
    source: File,
    roster: readonly Candidate[],
    index: number,
    signal: AbortSignal,
  ): Promise<ProtectedPage> {
    const geometry: Geometry = { turn: 0, corners: null, contrast: true };
    const image = await this.process({ kind: 'prepare', blob: source, geometry }, signal);
    const settings = await this.locate(image, geometry, roster, signal);
    return this.protect(image, settings, index, signal);
  }

  async locate(
    image: ProcessedPhoto,
    geometry: Geometry,
    roster: readonly Candidate[],
    signal: AbortSignal,
  ): Promise<PageSettings> {
    signal.throwIfAborted();
    const ocr = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancel!: () => void;
    const interrupted = new Promise<never>((_, reject) => {
      cancel = () => {
        ocr.abort();
        reject(new Error('Lectura local interrumpida.'));
      };
      timer = setTimeout(cancel, 30000);
      signal.addEventListener('abort', cancel, { once: true });
    });
    try {
      const lines = await Promise.race([this.read(image, ocr.signal, roster), interrupted]);
      signal.throwIfAborted();
      return { geometry, ...checkIdentity(lines, roster) };
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
    }
  }

  async protect(
    image: ProcessedPhoto,
    settings: PageSettings,
    index: number,
    signal: AbortSignal,
  ): Promise<ProtectedPage> {
    const result = await this.process(
      {
        kind: 'protect',
        blob: image.blob,
        masks: settings.masks,
        contrast: settings.geometry.contrast,
      },
      signal,
    );
    signal.throwIfAborted();
    if (
      result.blob.type !== 'image/jpeg' ||
      result.blob.size === 0 ||
      result.blob.size > EXAM_LIMITS.MAX_BOOKLET_PHOTO_BYTES
    )
      throw new Error('Copia protegida inválida.');
    return {
      ...settings,
      file: new File([result.blob], `pagina-${index}.jpg`, { type: 'image/jpeg', lastModified: 0 }),
    };
  }

  // One job per worker. Termination also releases its Wasm heap and pixel buffers.
  process(job: ImageJob, signal: AbortSignal): Promise<ProcessedPhoto> {
    return new Promise((resolve, reject) => {
      signal.throwIfAborted();
      const worker = new Worker(new URL('./image-preprocessing.worker', import.meta.url), {
        type: 'module',
      });
      const finish = (result?: ProcessedPhoto | null) => {
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
        worker.terminate();
        if (result?.blob.size) resolve(result);
        else reject(new Error('No se pudo proteger esta hoja en el dispositivo.'));
      };
      const cancel = () => finish();
      const timer = setTimeout(cancel, 30000);
      signal.addEventListener('abort', cancel, { once: true });
      worker.onerror = cancel;
      worker.onmessageerror = cancel;
      worker.onmessage = (event: MessageEvent<ImageResponse>) => finish(event.data.result);
      try {
        worker.postMessage({
          id: 1,
          job,
          wasmUrl: new URL('photo.wasm', this.assets).href,
        } satisfies ImageRequest);
      } catch {
        cancel();
      }
    });
  }

  async read(
    photo: ProcessedPhoto,
    signal: AbortSignal,
    roster: readonly Candidate[],
  ): Promise<Reading[]> {
    const { createWorker, OEM, PSM } = (await import('tesseract.js')).default;
    signal.throwIfAborted();
    const base = this.assets.href;
    // All assets are packaged by Angular. Only the local worker receives the bitmap.
    let failInit!: () => void;
    const failed = new Promise<never>((_, reject) => {
      failInit = () => reject(new Error('Lectura local no disponible'));
    });
    const worker = await Promise.race([
      failed,
      createWorker('spa', OEM.LSTM_ONLY, {
        errorHandler: failInit,
        workerPath: base + 'worker.min.js',
        workerBlobURL: false,
        corePath: base + 'tesseract-core-lstm.wasm.js',
        langPath: base.slice(0, -1),
        cacheMethod: 'none',
        gzip: true,
      }),
    ]);
    const terminate = () => {
      void worker.terminate();
    };
    try {
      signal.throwIfAborted();
      signal.addEventListener('abort', terminate, { once: true });
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
      const { data } = await worker.recognize(photo.blob, {}, { blocks: true });
      const lines = this.lines(data, photo);
      signal.throwIfAborted();
      if (checkIdentity(lines, roster).identity.kind !== 'unread') return lines;

      // Retry only the header as a block. Coordinates remain relative to the
      // full image. The region is a search window, never a mask or a crop.
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
      signal.throwIfAborted();
      const rectangle = {
        left: 0,
        top: 0,
        width: photo.width,
        height: Math.ceil(photo.height * 0.14),
      };
      const header = await worker.recognize(photo.blob, { rectangle }, { blocks: true });
      const combined = [...lines, ...this.lines(header.data, photo)];
      signal.throwIfAborted();
      // A privacy mask can cover a partial name. Keep it and finish reading
      // the top line unless the roster match is already unique or ambiguous.
      if (checkIdentity(combined, roster).identity.kind !== 'unread') return combined;

      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SINGLE_LINE ?? PSM.SINGLE_BLOCK,
      });
      signal.throwIfAborted();
      const topMarginRectangle = {
        left: 0,
        top: 0,
        width: photo.width,
        height: Math.ceil(photo.height * 0.085),
      };
      const topMargin = await worker.recognize(
        photo.blob,
        { rectangle: topMarginRectangle },
        { blocks: true },
      );
      return [...combined, ...this.lines(topMargin.data, photo)];
    } finally {
      signal.removeEventListener('abort', terminate);
      terminate();
    }
  }

  private lines(data: Page, photo: ProcessedPhoto): Reading[] {
    const lines: Reading[] = [];
    for (const block of data.blocks ?? [])
      for (const paragraph of block.paragraphs)
        for (const line of paragraph.lines) {
          const { x0, y0, x1, y1 } = line.bbox;
          if (x0 >= x1 || y0 >= y1) continue;
          const margin = Math.max(5, (y1 - y0) * 0.25);
          lines.push({
            text: line.text,
            confidence: line.confidence,
            region: {
              left: Math.max(0, (x0 - margin) / photo.width),
              top: Math.max(0, (y0 - margin) / photo.height),
              right: Math.min(1, (x1 + margin) / photo.width),
              bottom: Math.min(1, (y1 + margin) / photo.height),
            },
          });
        }
    return lines;
  }
}
