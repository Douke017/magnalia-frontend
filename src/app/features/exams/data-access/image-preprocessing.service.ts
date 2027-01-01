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

import { matchesEntireHeader, needsHeaderReview, suggestedStudents } from './vision-search';
import { LocalVisionService } from './local-vision.service';
import { decidePage, hasExposedName, repeatedNameBand } from './vision-policy';
import type { PhotoWarning } from './vision-regions';

function rethrowCancellation(signal: AbortSignal, error: unknown): void {
  signal.throwIfAborted();
  if (error instanceof DOMException && error.name === 'AbortError') throw error;
}

interface HeaderCheck {
  studentHints: string[];
  mask?: Mask;
  suggestion?: Mask;
  corroboratingHint?: string;
  uncertainHeader?: boolean;
}

// A detector may have returned a wide crop crossing the next exercise.
// Prefer the word contours for that row, keeping unrelated boxes editable.
function sameHeaderRow(zone: Mask, header: Mask): boolean {
  const mid = (zone.top + zone.bottom) / 2;
  return (
    mid >= header.top &&
    mid <= header.bottom &&
    zone.right > header.left &&
    zone.left < header.right
  );
}

// A word contour can miss a separated surname. Keep the full detection in
// both the editor and the privacy check instead of stacking two buttons.
function preservesNameWidth(header: Mask, names: readonly Mask[]): boolean {
  return names.every(
    (zone) =>
      !sameHeaderRow(zone, header) || (header.left <= zone.left && header.right >= zone.right),
  );
}

export interface PageSettings {
  readonly studentHints?: readonly string[];
  readonly corroboratingHint?: string;
  readonly uncertainHeader?: boolean;
  readonly warning?: PhotoWarning;
  readonly review?: boolean;
  readonly suggestions?: readonly Mask[];
  readonly nameRegions?: readonly Mask[];
  readonly possibleNameRegions?: readonly Mask[];
  readonly reader?: 'lines' | 'detector' | 'fallback';
  readonly geometry: Geometry;
  readonly masks: readonly Mask[];
  readonly identity: PageIdentity;
}
export interface ProtectedPage extends PageSettings {
  readonly exposedName?: boolean;
  readonly pendingNameReview?: boolean;
  readonly file: File;
}

interface HeaderBand {
  readonly topRatio: number;
  readonly bottomRatio: number;
  readonly singleLine: boolean;
}

interface EnhancedStrip {
  readonly blob: Blob;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly offsetTopPx: number;
}

const FALLBACK_HEADER_BANDS: readonly HeaderBand[] = [
  { topRatio: 0, bottomRatio: 0.14, singleLine: false },
  { topRatio: 0, bottomRatio: 0.085, singleLine: true },
];

const ENHANCED_HEADER_BANDS: readonly HeaderBand[] = [
  { topRatio: 0, bottomRatio: 0.165, singleLine: false },
  { topRatio: 0.008, bottomRatio: 0.112, singleLine: true },
  { topRatio: 0.068, bottomRatio: 0.158, singleLine: true },
];

export function expandHeaderLineMasks(masks: readonly Mask[]): Mask[] {
  return masks.map((mask) => {
    if (mask.top < 0.145 && mask.bottom <= 0.19) {
      return {
        left: Math.min(mask.left, 0.03),
        top: mask.top,
        right: Math.max(mask.right, 0.97),
        bottom: mask.bottom,
      };
    }
    return mask;
  });
}

async function buildEnhancedHeaderStrip(
  photo: ProcessedPhoto,
  topRatio: number,
  bottomRatio: number,
): Promise<EnhancedStrip | null> {
  if (
    photo.blob.size === 0 ||
    typeof createImageBitmap !== 'function' ||
    typeof OffscreenCanvas === 'undefined'
  ) {
    return null;
  }
  const srcTop = Math.max(0, Math.floor(photo.height * topRatio));
  const srcBottom = Math.min(photo.height, Math.ceil(photo.height * bottomRatio));
  const srcHeight = srcBottom - srcTop;
  if (photo.width < 32 || srcHeight < 12) return null;

  const targetWidth = Math.min(2200, Math.max(photo.width, 1600));
  const scale = targetWidth / photo.width;
  const outW = Math.round(photo.width * scale);
  const outH = Math.max(24, Math.round(srcHeight * scale));

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(photo.blob, 0, srcTop, photo.width, srcHeight);
    const canvas = new OffscreenCanvas(outW, outH);
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(bitmap, 0, 0, outW, outH);

    const frame = ctx.getImageData(0, 0, outW, outH);
    const { data } = frame;
    const pixelCount = outW * outH;
    const lum = new Uint8Array(pixelCount);
    for (let i = 0, p = 0; i < pixelCount; i++, p += 4) {
      lum[i] = (data[p]! * 77 + data[p + 1]! * 150 + data[p + 2]! * 29) >> 8;
    }

    // Normalize local paper illumination per horizontal tile so faint gray pencil strokes stand out
    const tileW = Math.max(32, Math.round(outW / 16));
    const tilesX = Math.ceil(outW / tileW);
    const tileBg = new Uint8Array(tilesX);
    const hist = new Uint32Array(256);

    for (let tx = 0; tx < tilesX; tx++) {
      hist.fill(0);
      const xStart = tx * tileW;
      const xEnd = Math.min(outW, xStart + tileW);
      let count = 0;
      for (let y = 0; y < outH; y += 2) {
        const rowOffset = y * outW;
        for (let x = xStart; x < xEnd; x += 2) {
          hist[lum[rowOffset + x]!]++;
          count++;
        }
      }
      const targetRank = Math.floor(count * 0.82);
      let acc = 0;
      let bg = 220;
      for (let v = 0; v < 256; v++) {
        acc += hist[v]!;
        if (acc >= targetRank) {
          bg = Math.max(96, v);
          break;
        }
      }
      tileBg[tx] = bg;
    }

    for (let y = 0; y < outH; y++) {
      const rowOffset = y * outW;
      for (let x = 0; x < outW; x++) {
        const idx = rowOffset + x;
        const tx = Math.min(tilesX - 1, Math.floor(x / tileW));
        const bg = tileBg[tx]!;
        const ratio = Math.min(1, lum[idx]! / bg);
        const boosted =
          ratio > 0.91 ? 255 : Math.max(0, Math.min(255, Math.round(Math.pow(ratio, 2.8) * 255)));
        const p = idx * 4;
        data[p] = boosted;
        data[p + 1] = boosted;
        data[p + 2] = boosted;
      }
    }
    ctx.putImageData(frame, 0, 0);
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    return {
      blob,
      scaleX: outW / photo.width,
      scaleY: outH / srcHeight,
      offsetTopPx: srcTop,
    };
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}

@Injectable({ providedIn: 'root' })
export class ImagePreprocessingService {
  private readonly vision = inject(LocalVisionService);
  private readonly document = inject(DOCUMENT);
  private readonly assets = new URL('local/', this.document.baseURI);

  async preparePage(
    source: File,
    roster: readonly Candidate[],
    index: number,
    signal: AbortSignal,
    previousStudentId?: string,
  ): Promise<ProtectedPage> {
    const geometry: Geometry = { turn: 0, corners: null, contrast: true };
    const image = await this.process({ kind: 'prepare', blob: source, geometry }, signal);
    const settings = await this.locate(image, geometry, roster, signal, previousStudentId);
    return this.protect(image, settings, index, signal);
  }

  async locate(
    image: ProcessedPhoto,
    geometry: Geometry,
    roster: readonly Candidate[],
    signal: AbortSignal,
    previousStudentId?: string,
  ): Promise<PageSettings> {
    signal.throwIfAborted();
    if (this.vision.supported) {
      try {
        const first = await this.vision.read(image.blob, 'lines', signal);
        signal.throwIfAborted();
        const initial = decidePage(first.lines, [], roster);
        if (!first.hasInk || initial.identity.kind !== 'unread') {
          return { geometry, ...initial, warning: first.warning, reader: 'lines' };
        }
        try {
          const extra = await this.vision.read(image.blob, 'detect', signal);
          signal.throwIfAborted();
          const decision = decidePage(first.lines, extra.lines, roster);
          const header: HeaderCheck =
            decision.identity.kind === 'unread' && roster.length
              ? await this.searchHeader(image.blob, roster, decision.suggestions, signal)
              : { studentHints: [] };
          const studentHints = [
            ...new Set([...(decision.studentHints ?? []), ...header.studentHints]),
          ];
          const repeated =
            previousStudentId &&
            decision.identity.kind === 'unread' &&
            !decision.masks.length &&
            !header.mask &&
            !header.suggestion &&
            studentHints.every((id) => id === previousStudentId)
              ? repeatedNameBand(first.lines, extra.lines, roster, previousStudentId)
              : undefined;
          const mask = header.mask ?? repeated?.inkBand;
          const proposal =
            !decision.masks.length &&
            header.suggestion &&
            preservesNameWidth(header.suggestion, decision.possibleNameRegions)
              ? header.suggestion
              : undefined;
          // Review the same shape the editor can actually apply.
          const reviewZone = (zone: Mask) => {
            if (proposal && sameHeaderRow(zone, proposal)) return proposal;
            if (zone === repeated?.region && repeated.inkBand) return repeated.inkBand;
            return zone;
          };
          const suggestions = proposal
            ? [proposal, ...decision.suggestions.filter((zone) => !sameHeaderRow(zone, proposal))]
            : decision.suggestions;
          return {
            geometry,
            ...decision,
            suggestions: suggestions.map((zone) =>
              zone === repeated?.region && repeated.inkBand ? repeated.inkBand : zone,
            ),
            possibleNameRegions: decision.possibleNameRegions.map(reviewZone),
            studentHints,
            uncertainHeader: header.uncertainHeader,
            corroboratingHint: header.corroboratingHint,
            masks: mask && !decision.masks.length ? [mask] : decision.masks,
            warning: first.warning,
            reader: 'detector',
          };
        } catch (error) {
          rethrowCancellation(signal, error);
          return { geometry, ...initial, warning: first.warning, review: true, reader: 'lines' };
        }
      } catch (error) {
        rethrowCancellation(signal, error);
        // Unsupported runtime or damaged assets. Keep the existing on-device reader available.
      }
    }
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
      return {
        geometry,
        ...decidePage(lines, [], roster),
        reader: 'fallback',
        review: true,
      };
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
    }
  }

  private async searchHeader(
    image: Blob,
    roster: readonly Candidate[],
    proposals: readonly Mask[],
    signal: AbortSignal,
  ): Promise<HeaderCheck> {
    try {
      const result = await this.vision.read(image, 'words', signal);
      signal.throwIfAborted();
      const groups = result.wordGroups ?? [];
      const studentHints = suggestedStudents(groups, roster);
      if (result.suggestedHeader) {
        const review = studentHints.length > 0 || needsHeaderReview(groups);
        return {
          studentHints: [],
          corroboratingHint: studentHints.length === 1 ? studentHints[0] : undefined,
          suggestion: review ? result.suggestedHeader : undefined,
          uncertainHeader: review,
        };
      }
      const student =
        studentHints.length === 1 ? roster.find((s) => s.id === studentHints[0]) : undefined;
      const mask = result.isolatedHeader;
      if (student && mask?.strips?.length === groups.length && matchesEntireHeader(groups, student))
        return { studentHints, mask };
      const review =
        needsHeaderReview(groups) ||
        !!(mask && proposals.some((zone) => sameHeaderRow(zone, mask)));
      const suggestion = review || studentHints.length ? mask : undefined;
      return {
        studentHints,
        suggestion,
        uncertainHeader: !studentHints.length && review ? true : undefined,
      };
    } catch (error) {
      rethrowCancellation(signal, error);
      // Optional lookup must preserve the detector's existing privacy decision.
      return { studentHints: [] };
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
      exposedName: hasExposedName(settings.nameRegions ?? [], settings.masks),
      pendingNameReview: hasExposedName(settings.possibleNameRegions ?? [], settings.masks),
      file: new File([result.blob], `pagina-${index}.jpg`, { type: 'image/jpeg', lastModified: 0 }),
    };
  }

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
      let combined = this.lines(data, photo);
      signal.throwIfAborted();

      if (checkIdentity(combined, roster).identity.kind !== 'unread') {
        return combined;
      }

      const canEnhanceHeader =
        photo.blob.size > 0 &&
        typeof createImageBitmap === 'function' &&
        typeof OffscreenCanvas !== 'undefined';
      const bands = canEnhanceHeader ? ENHANCED_HEADER_BANDS : FALLBACK_HEADER_BANDS;

      for (const band of bands) {
        signal.throwIfAborted();
        await worker.setParameters({
          tessedit_pageseg_mode: band.singleLine
            ? (PSM.SINGLE_LINE ?? PSM.SINGLE_BLOCK)
            : PSM.SINGLE_BLOCK,
        });
        signal.throwIfAborted();

        const strip = canEnhanceHeader
          ? await buildEnhancedHeaderStrip(photo, band.topRatio, band.bottomRatio)
          : null;
        signal.throwIfAborted();

        if (strip) {
          const recognized = await worker.recognize(strip.blob, {}, { blocks: true });
          combined = [...combined, ...this.stripLines(recognized.data, photo, strip)];
        } else {
          const top = Math.floor(photo.height * band.topRatio);
          const height = Math.max(1, Math.ceil(photo.height * band.bottomRatio) - top);
          const recognized = await worker.recognize(
            photo.blob,
            { rectangle: { left: 0, top, width: photo.width, height } },
            { blocks: true },
          );
          combined = [...combined, ...this.lines(recognized.data, photo)];
        }

        signal.throwIfAborted();
        if (checkIdentity(combined, roster).identity.kind !== 'unread') {
          return combined;
        }
      }

      return combined;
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

  private stripLines(data: Page, photo: ProcessedPhoto, strip: EnhancedStrip): Reading[] {
    const lines: Reading[] = [];
    for (const block of data.blocks ?? [])
      for (const paragraph of block.paragraphs)
        for (const line of paragraph.lines) {
          const { x0, y0, x1, y1 } = line.bbox;
          if (x0 >= x1 || y0 >= y1) continue;
          const origX0 = x0 / strip.scaleX;
          const origX1 = x1 / strip.scaleX;
          const origY0 = strip.offsetTopPx + y0 / strip.scaleY;
          const origY1 = strip.offsetTopPx + y1 / strip.scaleY;
          const margin = Math.max(5, (origY1 - origY0) * 0.28);
          lines.push({
            text: line.text,
            confidence: line.confidence,
            region: {
              left: Math.max(0, (origX0 - margin) / photo.width),
              top: Math.max(0, (origY0 - margin) / photo.height),
              right: Math.min(1, (origX1 + margin) / photo.width),
              bottom: Math.min(1, (origY1 + margin) / photo.height),
            },
          });
        }
    return lines;
  }
}
