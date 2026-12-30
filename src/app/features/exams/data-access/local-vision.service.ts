import { DOCUMENT, DestroyRef, Injectable, inject, signal } from '@angular/core';
import type { VisionReply, VisionRequest, VisionResult, VisionTask } from './vision-protocol';

@Injectable({ providedIn: 'root' })
export class LocalVisionService {
  private readonly assets = new URL('local/vision/', inject(DOCUMENT).baseURI).href;
  private worker?: Worker;
  private pending?: { id: number; finish: (reply: VisionResult | null) => void };
  private idle?: ReturnType<typeof setTimeout>;
  private sequence = 0;
  private wordsUnavailable = false;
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
    if (!this.supported || this.worker || this.loading) return;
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
        if (this.loading === loading) this.loading = undefined;
      });
    this.loading = loading;
  }

  async read(
    image: Blob,
    mode: 'lines' | 'detect' | 'words',
    signal: AbortSignal,
  ): Promise<VisionResult> {
    signal.throwIfAborted();
    if (mode === 'words' && this.wordsUnavailable) {
      return { lines: [], wordGroups: [], hasInk: false };
    }
    if (this.loading) {
      const cancel = () => this.close();
      signal.addEventListener('abort', cancel, { once: true });
      try {
        await this.loading;
      } finally {
        signal.removeEventListener('abort', cancel);
      }
      signal.throwIfAborted();
      if (!this.worker) throw new Error('Lector sin inicializar.');
    }
    if (this.phase() === 'fallback') throw new Error('Lector no disponible.');
    this.phase.set(mode === 'detect' ? 'detect' : this.worker ? 'ready' : 'loading');
    try {
      const result = await this.request({ type: mode, image }, signal);
      this.phase.set('ready');
      return result;
    } catch (error) {
      if (signal.aborted) this.phase.set('idle');
      else if (mode === 'words') {
        // A failed optional lookup must not disable the main reader on later pages.
        this.wordsUnavailable = true;
        this.phase.set('idle');
      } else if (this.phase() !== 'idle') this.phase.set('fallback');
      signal.throwIfAborted();
      throw error;
    }
  }

  close(): void {
    this.wordsUnavailable = false;
    this.loading = undefined;
    clearTimeout(this.idle);
    this.pending?.finish(null);
    this.worker?.terminate();
    this.worker = undefined;
    this.phase.set('idle');
  }

  private request(task: VisionTask, signal?: AbortSignal): Promise<VisionResult> {
    return new Promise((resolve, reject) => {
      if (this.pending) throw new Error('Lectura local ocupada.');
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
