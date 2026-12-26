import {
  DestroyRef,
  Injectable,
  InjectionToken,
  inject,
} from '@angular/core';
import {
  type ImagePreprocessWorkerRequest,
  type ImagePreprocessWorkerResponse,
  type SupportedPageMimeType,
  preprocessImageBytesOnCpu,
} from './image-preprocessing.cpu';

export interface CpuImageWorkerPort {
  postMessage(
    message: ImagePreprocessWorkerRequest,
    transfer: Transferable[],
  ): void;
  addEventListener(
    type: 'message',
    listener: (event: MessageEvent<ImagePreprocessWorkerResponse>) => void,
  ): void;
  addEventListener(
    type: 'error',
    listener: (event: ErrorEvent) => void,
  ): void;
  terminate(): void;
}

export type CpuImageWorkerFactory = () => CpuImageWorkerPort | null;

export const CPU_IMAGE_WORKER_FACTORY =
  new InjectionToken<CpuImageWorkerFactory>('CPU_IMAGE_WORKER_FACTORY', {
    providedIn: 'root',
    factory: () => () => {
      if (typeof Worker !== 'function') {
        return null;
      }
      try {
        return new Worker(
          new URL('./image-preprocessing.worker', import.meta.url),
          { type: 'module' },
        );
      } catch {
        return null;
      }
    },
  });

const WORKER_TIMEOUT_MS = 5_000;

interface PendingWorkerJob {
  readonly resolve: (bytes: Uint8Array) => void;
  readonly reject: (reason: Error) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

function resolveSupportedMime(file: File): SupportedPageMimeType | null {
  const normalized = file.type.trim().toLowerCase();
  if (normalized === 'image/jpeg' || normalized === 'image/png') {
    return normalized;
  }
  return null;
}

@Injectable({
  providedIn: 'root',
})
export class ImagePreprocessingService {
  private readonly destroyRef = inject(DestroyRef);
  private readonly createWorker = inject(CPU_IMAGE_WORKER_FACTORY);

  private worker: CpuImageWorkerPort | null = null;
  private workerDisabled = false;
  private nextRequestId = 1;
  private readonly pending = new Map<number, PendingWorkerJob>();

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.disposeWorker();
    });
  }

  async preprocessPageFile(file: File): Promise<File> {
    const mimeType = resolveSupportedMime(file);
    const sourceBuffer = await file.arrayBuffer();
    if (!mimeType) {
      return new File([sourceBuffer], file.name, {
        type: file.type,
        lastModified: file.lastModified,
      });
    }

    const processedBytes = await this.runCpuPreprocessing(
      sourceBuffer,
      mimeType,
    );
    const detachedCopy = new Uint8Array(processedBytes.byteLength);
    detachedCopy.set(processedBytes);

    return new File([detachedCopy], file.name, {
      type: mimeType,
      lastModified: file.lastModified,
    });
  }

  private async runCpuPreprocessing(
    sourceBuffer: ArrayBuffer,
    mimeType: SupportedPageMimeType,
  ): Promise<Uint8Array> {
    const activeWorker = this.ensureWorker();
    if (!activeWorker) {
      return preprocessImageBytesOnCpu({
        bytes: new Uint8Array(sourceBuffer),
        mimeType,
      }).bytes;
    }

    const workerCopy = sourceBuffer.slice(0);
    try {
      return await this.dispatchToWorker(activeWorker, workerCopy, mimeType);
    } catch {
      return preprocessImageBytesOnCpu({
        bytes: new Uint8Array(sourceBuffer),
        mimeType,
      }).bytes;
    }
  }

  private dispatchToWorker(
    worker: CpuImageWorkerPort,
    buffer: ArrayBuffer,
    mimeType: SupportedPageMimeType,
  ): Promise<Uint8Array> {
    return new Promise<Uint8Array>((resolve, reject) => {
      const id = this.nextRequestId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Tiempo agotado en Web Worker CPU.'));
      }, WORKER_TIMEOUT_MS);

      this.pending.set(id, { resolve, reject, timer });
      worker.postMessage({ id, buffer, mimeType }, [buffer]);
    });
  }

  private ensureWorker(): CpuImageWorkerPort | null {
    if (this.workerDisabled) {
      return null;
    }
    if (this.worker) {
      return this.worker;
    }
    const created = this.createWorker();
    if (!created) {
      this.workerDisabled = true;
      return null;
    }
    created.addEventListener('message', (event) => {
      const payload = event.data;
      const job = this.pending.get(payload.id);
      if (!job) {
        return;
      }
      clearTimeout(job.timer);
      this.pending.delete(payload.id);
      if (payload.ok) {
        job.resolve(new Uint8Array(payload.buffer));
      } else {
        job.reject(new Error(payload.reason));
      }
    });
    created.addEventListener('error', () => {
      this.failAllPending(new Error('Fallo en Web Worker CPU.'));
      this.disposeWorker();
      this.workerDisabled = true;
    });
    this.worker = created;
    return created;
  }

  private failAllPending(error: Error): void {
    for (const [, job] of this.pending) {
      clearTimeout(job.timer);
      job.reject(error);
    }
    this.pending.clear();
  }

  private disposeWorker(): void {
    this.failAllPending(new Error('Servicio de preprocesamiento cerrado.'));
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }
}
