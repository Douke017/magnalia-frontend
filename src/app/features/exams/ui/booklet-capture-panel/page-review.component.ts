import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import {
  ImagePreprocessingService,
  type ProtectedPage,
  type PageSettings,
} from '../../data-access/image-preprocessing.service';
import {
  fullPage,
  validCorners,
  type Point,
  type Mask,
  type Geometry,
  type ProcessedPhoto,
} from '../../data-access/image-preprocessing.cpu';
import type { Candidate, PageIdentity } from '../../data-access/photo-identity';

interface Review {
  source: File;
  roster: readonly Candidate[];
  index: number;
  resolve: (result: ProtectedPage | null) => void;
}

@Component({
  selector: 'app-page-review',
  templateUrl: './page-review.component.html',
  styleUrl: './page-review.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PageReviewComponent {
  private readonly service = inject(ImagePreprocessingService);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private active?: AbortController;
  private image?: ProcessedPhoto;
  private preview?: ProtectedPage;
  private geometry: Geometry = { turn: 0, corners: null, contrast: true };
  protected readonly inspection = signal<{ url: string; index: number } | null>(null);
  protected readonly job = signal<Review | null>(null);
  protected readonly stage = signal<'busy' | 'edit' | 'crop' | 'preview' | 'error'>('busy');
  protected readonly status = signal('');
  protected readonly url = signal('');
  private identity: PageIdentity = { kind: 'unread' };
  protected readonly boxes = signal<readonly Mask[]>([]);
  protected readonly points = signal<readonly Point[]>([]);

  protected readonly zoom = signal(false);
  protected readonly contrast = signal(true);
  protected readonly prompt = [
    'superior izquierda',
    'superior derecha',
    'inferior derecha',
    'inferior izquierda',
  ];
  constructor() {
    inject(DestroyRef).onDestroy(() => this.finish(null));
  }

  // The panel owns this URL. Inspect the actual outgoing copy without reprocessing it.
  inspect(url: string, index: number): void {
    if (this.job() || this.inspection()) return;
    this.zoom.set(false);
    this.inspection.set({ url, index });
    this.dialog().nativeElement.showModal();
  }

  review(
    source: File,
    roster: readonly Candidate[],
    index: number,
    saved: ProtectedPage,
  ): Promise<ProtectedPage | null> {
    if (this.job() || this.inspection()) return Promise.resolve(null);
    return new Promise((resolve) => {
      this.job.set({ source, roster, index, resolve });
      this.geometry = saved.geometry;
      this.boxes.set(saved.masks);
      this.identity = saved.identity;
      this.contrast.set(this.geometry.contrast);
      this.zoom.set(false);
      try {
        this.dialog().nativeElement.showModal();
      } catch {
        this.finish(null);
        return;
      }
      void this.prepare();
    });
  }

  private display(blob?: Blob): void {
    if (this.url()) URL.revokeObjectURL(this.url());
    this.url.set(blob ? URL.createObjectURL(blob) : '');
  }

  private start(message: string): AbortSignal {
    this.active?.abort();
    this.active = new AbortController();
    this.stage.set('busy');
    this.status.set(message);
    this.display();
    this.points.set([]);
    this.preview = undefined;
    return this.active.signal;
  }

  protected async prepare(change: Partial<Geometry> = {}): Promise<void> {
    const job = this.job();
    if (!job) return;
    const old = this.geometry;
    const next = { ...old, ...change };
    this.image = undefined;
    const signal = this.start('Ajustando la fotografía en el dispositivo…');
    try {
      const image = await this.service.process(
        { kind: 'prepare', blob: job.source, geometry: next },
        signal,
      );
      if (signal.aborted) return;
      if (next.corners !== old.corners) {
        // The new projection has its own coordinate space.
        this.status.set('Localizando zonas en el nuevo encuadre…');
        const settings = await this.service.locate(image, next, job.roster, signal);
        if (signal.aborted) return;
        this.identity = settings.identity;
        this.boxes.set(settings.masks);
      } else if (next.turn !== old.turn) {
        this.boxes.update((boxes) =>
          boxes.map((m) => ({
            top: m.left,
            right: 1 - m.top,
            bottom: m.right,
            left: 1 - m.bottom,
          })),
        );
      }
      this.image = image;
      this.geometry = next;
      this.contrast.set(next.contrast);
      this.status.set('');
      this.display(image.blob);
      this.stage.set('edit');
    } catch {
      if (!signal.aborted) this.fail();
    }
  }

  private fail(): void {
    this.stage.set('error');
    this.status.set(
      'La hoja sigue en tu dispositivo. Reintenta el procesamiento o toma otra foto.',
    );
  }

  protected useFullPage(): void {
    void this.prepare({ corners: fullPage, turn: 0 });
  }
  protected rotate(): void {
    void this.prepare({ turn: (this.geometry.turn + 1) % 4 });
  }
  protected crop(): void {
    const job = this.job();
    if (!job) return;
    this.points.set([]);
    this.status.set('');
    this.display(job.source);
    this.stage.set('crop');
  }

  private readonly paper = viewChild<ElementRef<HTMLElement>>('paper');
  protected readonly header = computed(() => {
    const last = this.boxes().at(-1);
    return last && last.top === 0 && last.left === 0 && last.right === 1 ? last : null;
  });

  protected coverHeader(): void {
    if (this.points().length || this.header()) return;
    this.boxes.update((boxes) => [...boxes, { left: 0, top: 0, right: 1, bottom: 0.08 }]);
    this.revealHeader();
  }

  protected adjustHeader(percent: number): void {
    if (!this.header() || !Number.isFinite(percent)) return;
    this.boxes.update((boxes) => [
      ...boxes.slice(0, -1),
      { left: 0, top: 0, right: 1, bottom: Math.max(0.001, Math.min(1, percent / 100)) },
    ]);
  }

  private revealHeader(): void {
    const viewport = this.paper()?.nativeElement.closest('.viewport');
    if (viewport) viewport.scrollTop = 0;
  }

  // The gutter is measured in CSS pixels. Only taps outside the paper are
  // projected to its edges, independently of the current zoom.
  private location(event: MouseEvent, dragging = false): Point | null {
    const bounds = this.paper()?.nativeElement.getBoundingClientRect();
    if (!bounds?.width || !bounds.height) return null;
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    if (!dragging && (x < -22 || x > bounds.width + 22 || y < -22 || y > bounds.height + 22))
      return null;
    return {
      x: Math.max(0, Math.min(1, x / bounds.width)),
      y: Math.max(0, Math.min(1, y / bounds.height)),
    };
  }

  protected movePoint(event: PointerEvent, index: number): void {
    if (!(event.currentTarget as HTMLElement).hasPointerCapture(event.pointerId)) return;
    const point = this.location(event, true);
    if (point) this.points.update((points) => points.map((p, i) => (i === index ? point : p)));
  }

  protected mark(event: MouseEvent): void {
    const pt = this.location(event);
    if (!pt) return;
    const points = [...this.points(), pt];
    this.status.set('');
    if (this.stage() === 'crop') {
      if (points.length < 4) {
        this.points.set(points);
        return;
      }
      this.points.set([]);
      if (validCorners(points)) void this.prepare({ corners: points });
      else this.status.set('Marca las cuatro esquinas en el orden indicado sin cruzar los lados.');
      return;
    }
    if (this.stage() !== 'edit') return;

    if (points.length === 1) {
      this.points.set(points);
      return;
    }
    this.points.set([]);
    const p = points[0];
    if (Math.abs(pt.x - p.x) < 0.003 || Math.abs(pt.y - p.y) < 0.003) {
      this.status.set('La zona es demasiado pequeña. Marca dos esquinas opuestas.');
      return;
    }
    this.boxes.update((list) => [
      ...list,
      {
        left: Math.min(pt.x, p.x),
        right: Math.max(pt.x, p.x),
        top: Math.min(pt.y, p.y),
        bottom: Math.max(pt.y, p.y),
      },
    ]);
  }

  protected undo(): void {
    if (this.points().length) this.points.update((p) => p.slice(0, -1));
    else this.boxes.update((list) => list.slice(0, -1));
  }

  protected async protect(): Promise<void> {
    const job = this.job(),
      image = this.image;
    if (!job || !image || this.stage() !== 'edit' || this.points().length) return;
    const signal = this.start('Preparando la copia protegida…');
    const settings: PageSettings = {
      geometry: this.geometry,
      identity: this.identity,
      masks: this.boxes(),
    };
    try {
      const prepared = await this.service.protect(image, settings, job.index, signal);
      if (signal.aborted) return;
      this.preview = prepared;
      this.display(prepared.file);
      this.stage.set('preview');
    } catch {
      if (!signal.aborted) this.fail();
    }
  }

  protected editAgain(): void {
    if (!this.image) return;
    this.preview = undefined;
    this.points.set([]);
    this.status.set('');
    this.display(this.image.blob);
    this.stage.set('edit');
  }

  protected accept(): void {
    if (this.stage() === 'preview' && this.preview) this.finish(this.preview);
  }
  cancel(): void {
    this.finish(null);
  }

  protected finish(result: null | ProtectedPage): void {
    if (this.inspection()) {
      this.inspection.set(null);
      this.dialog().nativeElement.close();
      return;
    }
    const job = this.job();
    if (!job) return;
    this.active?.abort();
    this.display();
    this.job.set(null);
    this.image = undefined;
    this.preview = undefined;
    this.boxes.set([]);
    this.dialog()?.nativeElement.close?.();
    job.resolve(result);
    this.identity = { kind: 'unread' };
  }
}
