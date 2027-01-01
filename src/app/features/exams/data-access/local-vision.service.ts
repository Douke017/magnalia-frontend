import { DOCUMENT, DestroyRef, Injectable, inject, signal } from '@angular/core';
import type { VisionReply, VisionRequest, VisionResult, VisionTask } from './vision-protocol';

interface QueuedRead {
  start(): void;
  cancel(): void;
}

@Injectable({ providedIn: 'root' })
export class LocalVisionService {
  private readonly assets = new URL('local/vision/', inject(DOCUMENT).baseURI).href;
  private worker?: Worker;
  private pending?: { id: number; finish: (reply: VisionResult | null) => void };
  private idle?: ReturnType<typeof setTimeout>;
  private sequence = 0;
  private wordsUnavailable = false;
  private readonly waiting: QueuedRead[] = [];
  private active?: QueuedRead;
  private loading?: Promise<void>;
  private readonly phase = signal<'idle' | 'loading' | 'ready' | 'detect' | 'fallback'>('idle');
  readonly state = this.phase.asReadonly();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.close());
  }

  get supported() {
    return (
      typeof Worker !== 'undefined' &&
      typeof OffscreenCanvas !== 'undefined' &&
      typeof createImageBitmap === 'function' &&
      !!globalThis.crypto?.subtle
    );
  }

  warmUp(): void {
    if (!this.supported || this.worker || this.loading || this.active) return;
    this.phase.set('loading');
    const loading = this.request({ type: 'load' })
      .then(
        () => {
          if (this.loading === loading) this.phase.set('ready');
        },
        () => {
          if (this.loading === loading) this.phase.set('fallback');
        },
      )
      .finally(() => {
        if (this.loading === loading) {
          this.loading = undefined;
          this.dispatch();
        }
      });
    this.loading = loading;
  }

  async read(
    image: Blob,
    mode: 'lines' | 'detect' | 'words',
    signal: AbortSignal,
  ): Promise<VisionResult> {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const job: QueuedRead = {
        cancel: () => {
          signal.removeEventListener('abort', job.cancel);
          const index = this.waiting.indexOf(job);
          if (index !== -1) this.waiting.splice(index, 1);
          reject(signal.reason ?? new DOMException('Lectura cancelada.', 'AbortError'));
          if (this.loading && !this.waiting.length) this.close();
        },
        start: () => {
          signal.removeEventListener('abort', job.cancel);
          this.execute(job, image, mode, signal).then(resolve, reject);
        },
      };
      signal.addEventListener('abort', job.cancel, { once: true });
      this.waiting.push(job);
      this.dispatch();
    });
  }

  // Dispatch only after the preceding task has settled its phase and worker.
  private dispatch(): void {
    if (this.active || this.loading) return;
    this.active = this.waiting.shift();
    this.active?.start();
  }

  private async execute(
    job: QueuedRead,
    image: Blob,
    mode: 'lines' | 'detect' | 'words',
    signal: AbortSignal,
  ): Promise<VisionResult> {
    try {
      signal.throwIfAborted();
      if (mode === 'words' && this.wordsUnavailable) {
        return { lines: [], wordGroups: [], hasInk: false };
      }
      if (this.phase() === 'fallback') throw new Error('Lector no disponible.');
      this.phase.set(mode === 'detect' ? 'detect' : this.worker ? 'ready' : 'loading');
      const result = await this.request({ type: mode, image }, signal);
      signal.throwIfAborted();
      if (this.active !== job) throw new DOMException('Lectura cancelada.', 'AbortError');
      this.phase.set('ready');
      return result;
    } catch (error) {
      if (this.active !== job) throw new DOMException('Lectura cancelada.', 'AbortError');
      if (signal.aborted) this.phase.set('idle');
      else if (mode === 'words' && this.phase() !== 'fallback') {
        // A failed optional lookup must not disable the main reader on later pages.
        this.wordsUnavailable = true;
        this.phase.set('idle');
      } else if (this.phase() !== 'idle') this.phase.set('fallback');
      signal.throwIfAborted();
      throw error;
    } finally {
      if (this.active === job) {
        this.active = undefined;
        this.dispatch();
      }
    }
  }

  close(): void {
    this.wordsUnavailable = false;
    this.loading = undefined;
    this.active = undefined;
    for (const job of this.waiting.splice(0)) job.cancel();
    clearTimeout(this.idle);
    this.pending?.finish(null);
    this.worker?.terminate();
    this.worker = undefined;
    this.phase.set('idle');
  }

  private request(task: VisionTask, signal?: AbortSignal): Promise<VisionResult> {
    return new Promise((resolve, reject) => {
      clearTimeout(this.idle);
      const worker = (this.worker ??= new Worker(new URL('./vision.worker', import.meta.url), {
        type: 'module',
      }));
      const id = ++this.sequence;
      const finish = (result: VisionResult | null) => {
        if (this.pending?.id !== id) return;
        this.pending = undefined;
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
        if (!result) {
          worker.terminate();
          this.worker = undefined;
          reject(new Error('Lectura local no disponible.'));
          return;
        }
        this.idle = setTimeout(() => this.close(), 90000);
        resolve(result);
      };
      const cancel = () => finish(null);
      const timer = setTimeout(cancel, task.type === 'load' ? 60000 : 30000);
      this.pending = { id, finish };
      worker.onerror = worker.onmessageerror = cancel;
      worker.onmessage = (event: MessageEvent<VisionReply>) => {
        if (event.data.id === id) finish(event.data.result);
      };
      signal?.addEventListener('abort', cancel, { once: true });
      try {
        worker.postMessage({ ...task, id, assets: this.assets } satisfies VisionRequest);
      } catch {
        cancel();
      }
    });
  }
}
